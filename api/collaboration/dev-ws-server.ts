import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import { Effect } from "effect";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";

import { decodeClientMessage } from "../../src/features/collaboration/collaboration-protocol.js";
import { normalizeIpAddress } from "../../src/features/collaboration/cosmosNames.js";
import { authorizeCollabUser, resolveGuestIdentity } from "../_access.js";
import { RoomRegistry } from "./project-room.js";

const COLLAB_WS_PATH = "/api/collab/ws";

export const collabRegistry = new RoomRegistry();

function readHeaderString(header: string | Array<string> | undefined): string {
  if (typeof header === "string") {
    return header;
  }
  if (Array.isArray(header)) {
    return header[0] ?? "";
  }
  return "";
}

export function extractClientIp(req: {
  headers: IncomingMessage["headers"];
  socket?: { remoteAddress?: string | undefined } | undefined;
}): string {
  const cfConnectingIp = readHeaderString(req.headers["cf-connecting-ip"]);
  if (cfConnectingIp.trim()) {
    return normalizeIpAddress(cfConnectingIp);
  }
  const forwardedFor = readHeaderString(req.headers["x-forwarded-for"]);
  if (forwardedFor.trim()) {
    return normalizeIpAddress(forwardedFor);
  }
  const realIp = readHeaderString(req.headers["x-real-ip"]);
  if (realIp.trim()) {
    return normalizeIpAddress(realIp);
  }
  return normalizeIpAddress(req.socket?.remoteAddress ?? "");
}

export function resolveDevIdentity(guestSeed?: string) {
  const guest = resolveGuestIdentity("owner", 0, guestSeed);
  return { userId: guest.userId, email: guest.email, name: guest.name ?? "" };
}

function rejectUpgrade(socket: Duplex, statusCode: number, reason: string) {
  socket.write(`HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

type UpgradeableServer = {
  on(event: "upgrade", listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): void;
  off(event: "upgrade", listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): void;
};

export function attachCollaborationWebSocket(httpServer: UpgradeableServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 6 * 1024 * 1024 });

  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const requestUrl = new URL(req.url ?? "/", "http://localhost");
    if (requestUrl.pathname !== COLLAB_WS_PATH) {
      return;
    }
    const projectId = requestUrl.searchParams.get("projectId")?.trim() ?? "";
    const token = requestUrl.searchParams.get("token")?.trim() ?? "";
    const shareToken = requestUrl.searchParams.get("share")?.trim() ?? "";
    const guestId = requestUrl.searchParams.get("guest")?.trim() ?? "";
    if (!projectId) {
      rejectUpgrade(socket, 400, "Bad Request");
      return;
    }

    Effect.runFork(
      authorizeCollabUser({ projectId, token, shareToken, guestId }).pipe(
        Effect.match({
          onSuccess: (authUser) => {
            if (!authUser) {
              rejectUpgrade(socket, 403, "Forbidden");
              return;
            }
            wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
              const sessionId = randomUUID();
              const room = collabRegistry.getOrCreate(projectId);
              const send = (message: unknown) => {
                if (ws.readyState === ws.OPEN) {
                  ws.send(JSON.stringify(message));
                }
              };
              const onRevoke = () => {
                ws.close(1008, "Access revoked.");
              };
              const authInput = { projectId, token, shareToken, guestId };
              let mutationQueue = Promise.resolve();

              ws.on("message", (data) => {
                const raw = typeof data === "string" ? data : Buffer.isBuffer(data) ? data.toString("utf8") : "";
                if (!raw) {
                  return;
                }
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
                              currentUser.userId !== authUser.userId ||
                              (decoded._tag === "Some" &&
                                decoded.value.type !== "join" &&
                                !room.refreshSessionAccess(sessionId, currentUser))
                            ) {
                              room.revokeSessionAccess(sessionId, "Project access could not be verified.");
                              return;
                            }
                            room.handleRawMessage(sessionId, currentUser, raw, send, onRevoke);
                          },
                          onFailure: () => {
                            room.revokeSessionAccess(sessionId, "Project access could not be verified.");
                          },
                        }),
                      ),
                    ),
                  )
                  .catch(() => room.revokeSessionAccess(sessionId, "Project access could not be verified."));
              });
              ws.on("close", () => {
                room.leave(sessionId);
                collabRegistry.deleteIfEmpty(projectId);
              });
              ws.on("error", () => {
                room.leave(sessionId);
                collabRegistry.deleteIfEmpty(projectId);
              });
            });
          },
          onFailure: () => {
            rejectUpgrade(socket, 401, "Unauthorized");
          },
        }),
      ),
    );
  };

  httpServer.on("upgrade", handleUpgrade);
  return () => {
    httpServer.off("upgrade", handleUpgrade);
    wss.close();
  };
}
