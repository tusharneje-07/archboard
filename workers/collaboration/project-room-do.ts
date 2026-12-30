// Cloudflare Durable Object entrypoint for Archboard live collaboration.
// Enforces authoritative Zanzibar roles with instant ACL push invalidation and SQLite persistence.
import { Effect } from "effect";

import { authorizeCollabUser } from "../../api/_access.js";
import type { AclSyncEvent } from "../../api/collaboration/acl-sync.js";
import { decodeAclSyncEvent } from "../../api/collaboration/acl-sync.js";
import { ProjectRoom } from "../../api/collaboration/project-room.js";
import type { PersistedRoomState, RoomRole, RoomUser } from "../../api/collaboration/project-room.js";
import { decodeClientMessage } from "../../src/features/collaboration/collaboration-protocol.js";

const ROOM_STATE_KEY = "room_state";
const PERSIST_DEBOUNCE_MS = 500;

function parseRoomRole(value: string | null): RoomRole {
  if (value === "owner" || value === "editor") {
    return value;
  }
  return "viewer";
}

type CfWebSocket = {
  accept(): void;
  send(data: string): void;
  close?(code?: number, reason?: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close" | "error", listener: () => void): void;
};

type CfWebSocketPair = { 0: CfWebSocket; 1: CfWebSocket };

declare const WebSocketPair: { new (): CfWebSocketPair };

type CfResponseInit = { status: number; webSocket?: CfWebSocket };

type CfStorage = {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
};

type CfDurableObjectState = {
  id: { toString(): string };
  storage?: CfStorage;
  blockConcurrencyWhile?(callback: () => Promise<void>): Promise<void>;
};

export class ProjectRoomDurableObject {
  private readonly room: ProjectRoom;
  private readonly storage?: CfStorage | undefined;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor(state: CfDurableObjectState) {
    this.storage = state.storage;
    this.room = new ProjectRoom(state.id.toString(), {
      onStateChange: () => this.schedulePersist(),
    });
    if (state.storage && state.blockConcurrencyWhile) {
      const storage = state.storage;
      void state.blockConcurrencyWhile(async () => {
        const persisted = await storage.get<PersistedRoomState>(ROOM_STATE_KEY);
        if (persisted) {
          this.room.hydrate(persisted);
        }
      });
    }
  }

  private schedulePersist(): void {
    if (!this.storage) {
      return;
    }
    this.dirty = true;
    if (this.persistTimer !== null) {
      return;
    }
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushPersist();
    }, PERSIST_DEBOUNCE_MS);
  }

  private flushPersist(): Promise<void> {
    if (!this.storage || !this.dirty) {
      return Promise.resolve();
    }
    this.dirty = false;
    return this.storage.put(ROOM_STATE_KEY, this.room.exportState());
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Internal ACL push invalidation from the Worker right after DB ACL mutations.
    if (url.pathname === "/internal/acl-sync" && request.method === "POST") {
      let parsed: unknown;
      try {
        parsed = await request.json();
      } catch {
        return new Response("Invalid JSON.", { status: 400 });
      }
      const decoded = decodeAclSyncEvent(parsed);
      if (decoded._tag === "None") {
        return new Response("Invalid ACL sync payload.", { status: 400 });
      }
      const event: AclSyncEvent = decoded.value;
      if (event.kind === "user_role") {
        this.room.updateUserRole(event.userId, event.role);
      } else if (event.kind === "revoke_user") {
        this.room.revokeUser(event.userId);
      } else if (event.kind === "link_role") {
        this.room.updateLinkRole(event.role);
      } else {
        this.room.revokeLinkAccess();
      }
      return Response.json({ ok: true });
    }

    const upgrade = request.headers.get("Upgrade");
    if (upgrade !== "websocket") {
      return new Response("Expected WebSocket upgrade.", { status: 426 });
    }
    const userId = request.headers.get("x-archboard-user-id") ?? "";
    const email = request.headers.get("x-archboard-user-email") ?? "";
    const name = request.headers.get("x-archboard-user-name") ?? "";
    const role = parseRoomRole(request.headers.get("x-archboard-user-role"));
    const isGuest = request.headers.get("x-archboard-is-guest") === "1";
    const linkRoleValue = request.headers.get("x-archboard-link-role");
    const linkRole = linkRoleValue === "viewer" || linkRoleValue === "editor" ? linkRoleValue : null;
    const fallbackRoleValue = request.headers.get("x-archboard-fallback-role");
    const fallbackRole = fallbackRoleValue === "none" ? null : parseRoomRole(fallbackRoleValue);
    if (!userId) {
      return new Response("Unauthorized.", { status: 401 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const sessionId = crypto.randomUUID();
    const send = (message: unknown) => {
      server.send(JSON.stringify(message));
    };

    const user = name ? { userId, email, name, role, isGuest } : { userId, email, role, isGuest };
    const onRevoke = () => {
      server.close?.(1008, "Access revoked.");
    };
    const authInput = {
      projectId: url.searchParams.get("projectId")?.trim() ?? "",
      token: url.searchParams.get("token")?.trim() ?? "",
      shareToken: url.searchParams.get("share")?.trim() ?? "",
      guestId: url.searchParams.get("guest")?.trim() ?? "",
    };
    const roomUser: RoomUser = { ...user };
    if (linkRole) {
      roomUser.linkRole = linkRole;
      roomUser.fallbackRole = fallbackRole;
    }
    let mutationQueue = Promise.resolve();
    const onDisconnect = () => {
      this.room.leave(sessionId);
      if (this.room.size === 0) {
        if (this.persistTimer !== null) {
          clearTimeout(this.persistTimer);
          this.persistTimer = null;
        }
        void this.flushPersist();
      }
    };

    server.addEventListener("message", (event) => {
      if (typeof event.data === "string") {
        const raw = event.data;
        const decoded = (() => {
          try {
            return decodeClientMessage(JSON.parse(raw));
          } catch {
            return decodeClientMessage(null);
          }
        })();
        mutationQueue = mutationQueue
          .then(() =>
            Effect.runPromise(
              authorizeCollabUser(authInput).pipe(
                Effect.match({
                  onSuccess: (currentUser) => {
                    if (
                      !currentUser ||
                      currentUser.userId !== userId ||
                      (decoded._tag === "Some" &&
                        decoded.value.type !== "join" &&
                        !this.room.refreshSessionAccess(sessionId, currentUser))
                    ) {
                      this.room.revokeSessionAccess(sessionId, "Project access could not be verified.");
                      return;
                    }
                    this.room.handleRawMessage(sessionId, currentUser, raw, send, onRevoke);
                  },
                  onFailure: () => {
                    this.room.revokeSessionAccess(sessionId, "Project access could not be verified.");
                  },
                }),
              ),
            ),
          )
          .catch(() => this.room.revokeSessionAccess(sessionId, "Project access could not be verified."));
      }
    });
    server.addEventListener("close", onDisconnect);
    server.addEventListener("error", onDisconnect);

    const init: CfResponseInit = { status: 101, webSocket: client };
    return new Response(null, init);
  }
}
