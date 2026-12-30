import {
  COLLAB_PROTOCOL_VERSION,
  applyCollabOperation,
  collaboratorColor,
  decodeClientMessage,
  sanitizeDiagram,
} from "../../src/features/collaboration/collaboration-protocol.js";
import type {
  ClientMessage,
  DiagramSnapshot,
  PeerPresence,
  ServerMessage,
} from "../../src/features/collaboration/collaboration-protocol.js";

export type RoomSend = (message: ServerMessage) => void;

export type PersistedRoomState = {
  revision: number;
  snapshot: DiagramSnapshot | null;
};

type RoomSession = {
  sessionId: string;
  userId: string;
  send: RoomSend;
  peer: PeerPresence;
};

const MAX_SEEN_OP_IDS = 1000;

/**
 * Runtime-agnostic authoritative collaboration room.
 * Runs identically inside the Vite dev WebSocket middleware, a Node.js server,
 * or a Cloudflare Durable Object with SQLite-backed persistence.
 */
export class ProjectRoom {
  readonly projectId: string;
  private readonly sessions = new Map<string, RoomSession>();
  private readonly seenOpIds = new Set<string>();
  private readonly seenOpOrder: Array<string> = [];
  private readonly onStateChange?: (() => void) | undefined;
  private revision = 0;
  private snapshot: DiagramSnapshot | null = null;

  constructor(projectId: string, options?: { onStateChange?: () => void }) {
    this.projectId = projectId;
    this.onStateChange = options?.onStateChange;
  }

  get size() {
    return this.sessions.size;
  }

  get currentRevision() {
    return this.revision;
  }

  get currentSnapshot(): DiagramSnapshot | null {
    return this.snapshot;
  }

  exportState(): PersistedRoomState {
    return {
      revision: this.revision,
      snapshot: this.snapshot,
    };
  }

  hydrate(state: PersistedRoomState | null | undefined): void {
    if (!state) {
      return;
    }
    this.revision = Number.isFinite(state.revision) && state.revision >= 0 ? state.revision : 0;
    this.snapshot = state.snapshot ? sanitizeDiagram(state.snapshot) : null;
  }

  handleRawMessage(
    sessionId: string,
    authenticatedUser: { userId: string; email: string; name?: string },
    raw: string,
    send: RoomSend,
  ): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      send({ type: "error", message: "Invalid JSON message." });
      return;
    }
    const decoded = decodeClientMessage(parsed);
    if (decoded._tag === "None") {
      send({ type: "error", message: "Invalid collaboration message." });
      return;
    }
    this.handleMessage(sessionId, authenticatedUser, decoded.value, send);
  }

  handleMessage(
    sessionId: string,
    authenticatedUser: { userId: string; email: string; name?: string },
    message: ClientMessage,
    send: RoomSend,
  ): void {
    if (message.type === "ping") {
      send({ type: "pong" });
      return;
    }

    if (message.type === "join") {
      if (message.protocolVersion !== COLLAB_PROTOCOL_VERSION) {
        send({ type: "error", message: "Unsupported collaboration protocol version." });
        return;
      }
      if (!this.snapshot && message.initialDiagram) {
        this.snapshot = sanitizeDiagram(message.initialDiagram);
        this.onStateChange?.();
      }
      const displayName =
        authenticatedUser.name?.trim() ||
        message.user.name.trim() ||
        authenticatedUser.email.split("@")[0] ||
        "Collaborator";
      const peer: PeerPresence = {
        sessionId,
        userId: authenticatedUser.userId,
        name: displayName,
        email: authenticatedUser.email,
        color: collaboratorColor(authenticatedUser.userId || authenticatedUser.email),
        cursor: null,
        selectedNodeIds: [],
      };
      this.sessions.set(sessionId, { sessionId, userId: authenticatedUser.userId, send, peer });

      const otherPeers: Array<PeerPresence> = [];
      for (const [id, session] of this.sessions) {
        if (id !== sessionId) {
          otherPeers.push(session.peer);
        }
      }

      send({
        type: "snapshot",
        sessionId,
        revision: this.revision,
        hasDiagram: this.snapshot !== null,
        nodes: this.snapshot ? this.snapshot.nodes : [],
        edges: this.snapshot ? this.snapshot.edges : [],
        peers: otherPeers,
      });

      this.broadcastExcept(sessionId, { type: "peer_joined", peer });
      return;
    }

    const session = this.sessions.get(sessionId);
    if (!session) {
      send({ type: "error", message: "Join the project room before sending updates." });
      return;
    }

    if (message.type === "presence") {
      const updatedPeer: PeerPresence = {
        ...session.peer,
        cursor: message.cursor ?? session.peer.cursor,
        selectedNodeIds: [...message.selectedNodeIds],
      };
      session.peer = updatedPeer;
      this.broadcastExcept(sessionId, { type: "presence", peer: updatedPeer });
      return;
    }

    // Operation message: deduplicate by opId, advance authoritative revision, apply, ack, broadcast.
    if (this.seenOpIds.has(message.opId)) {
      send({ type: "ack", opId: message.opId, revision: this.revision });
      return;
    }
    this.recordOpId(message.opId);
    this.snapshot = applyCollabOperation(this.snapshot, message.op);
    this.revision += 1;
    this.onStateChange?.();

    send({ type: "ack", opId: message.opId, revision: this.revision });
    this.broadcastExcept(sessionId, {
      type: "patch",
      revision: this.revision,
      opId: message.opId,
      senderSessionId: sessionId,
      op: message.op,
    });
  }

  leave(sessionId: string): void {
    const existed = this.sessions.delete(sessionId);
    if (existed) {
      this.broadcastExcept(sessionId, { type: "peer_left", sessionId });
    }
  }

  private recordOpId(opId: string): void {
    this.seenOpIds.add(opId);
    this.seenOpOrder.push(opId);
    if (this.seenOpOrder.length > MAX_SEEN_OP_IDS) {
      const oldest = this.seenOpOrder.shift();
      if (oldest) {
        this.seenOpIds.delete(oldest);
      }
    }
  }

  private broadcastExcept(senderSessionId: string, message: ServerMessage): void {
    for (const [id, session] of this.sessions) {
      if (id !== senderSessionId) {
        session.send(message);
      }
    }
  }
}

export class RoomRegistry {
  private readonly rooms = new Map<string, ProjectRoom>();

  getOrCreate(projectId: string): ProjectRoom {
    const existing = this.rooms.get(projectId);
    if (existing) {
      return existing;
    }
    const created = new ProjectRoom(projectId);
    this.rooms.set(projectId, created);
    return created;
  }

  deleteIfEmpty(projectId: string): void {
    const room = this.rooms.get(projectId);
    if (room && room.size === 0) {
      this.rooms.delete(projectId);
    }
  }
}
