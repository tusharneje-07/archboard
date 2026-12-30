// Cloudflare Durable Object entrypoint for Archboard live collaboration.
// Reuses the runtime-agnostic `ProjectRoom` engine and persists snapshots in DO storage.
import { ProjectRoom } from "../../api/collaboration/project-room.js";
import type { PersistedRoomState } from "../../api/collaboration/project-room.js";

const ROOM_STATE_KEY = "room_state";
const PERSIST_DEBOUNCE_MS = 500;

type CfWebSocket = {
  accept(): void;
  send(data: string): void;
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

  fetch(request: Request): Response {
    const upgrade = request.headers.get("Upgrade");
    if (upgrade !== "websocket") {
      return new Response("Expected WebSocket upgrade.", { status: 426 });
    }
    const url = new URL(request.url);
    const userId = request.headers.get("x-archboard-user-id") ?? url.searchParams.get("userId") ?? "";
    const email = request.headers.get("x-archboard-user-email") ?? url.searchParams.get("email") ?? "";
    const name = request.headers.get("x-archboard-user-name") ?? url.searchParams.get("name") ?? "";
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

    const user = name ? { userId, email, name } : { userId, email };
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
        this.room.handleRawMessage(sessionId, user, event.data, send);
      }
    });
    server.addEventListener("close", onDisconnect);
    server.addEventListener("error", onDisconnect);

    const init: CfResponseInit = { status: 101, webSocket: client };
    return new Response(null, init);
  }
}
