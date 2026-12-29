import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import { and, eq, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";

import { cosmosNameForSeed, normalizeIpAddress } from "../../src/features/collaboration/cosmosNames.js";
import { query } from "../_db.js";
import { getDevTunnelConfig, isGuestTunnelRequest } from "../_dev-tunnel.js";
import { isDev, workosApiBaseUrl } from "../_env.js";
import { projectCollaborators, projects } from "../_schema.js";
import { resolveWorkOSUserEmail, verifyUser } from "../_workos-user.js";
import { RoomRegistry } from "./project-room.js";

const COLLAB_WS_PATH = "/api/collab/ws";

const registry = new RoomRegistry();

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

export function resolveDevIdentity(ip: string) {
  const normalized = normalizeIpAddress(ip);
  const hash = createHash("sha256").update(normalized).digest("hex").slice(0, 12);
  const userId = `ip-${hash}`;
  return {
    userId,
    email: "",
    name: cosmosNameForSeed(userId),
  };
}

function authorizeConnection(projectId: string, token: string, clientIp: string, isTunnelGuest: boolean) {
  return Effect.gen(function* () {
    if (isDev) {
      if (isTunnelGuest) {
        const tunnelConfig = getDevTunnelConfig();
        if (!tunnelConfig.enabled || !tunnelConfig.sharedProjectId || projectId !== tunnelConfig.sharedProjectId) {
          return null;
        }
      }
      return resolveDevIdentity(clientIp);
    }
    const syntheticReq = {
      method: "GET",
      url: COLLAB_WS_PATH,
      headers: { authorization: token ? `Bearer ${token}` : "" },
    };
    const verified = yield* verifyUser(syntheticReq);
    const email =
      verified.email?.trim().toLowerCase() || (yield* resolveWorkOSUserEmail(workosApiBaseUrl, verified.userId)) || "";

    const project = (yield* query(
      (db) =>
        db
          .select({ id: projects.id, userId: projects.userId })
          .from(projects)
          .where(eq(projects.id, projectId))
          .limit(1),
      "collab.findProject",
    ))[0];
    if (!project) {
      return null;
    }
    if (project.userId === verified.userId) {
      return { userId: verified.userId, email };
    }
    const matchCondition = email
      ? or(eq(projectCollaborators.userId, verified.userId), sql`lower(${projectCollaborators.email}) = ${email}`)
      : eq(projectCollaborators.userId, verified.userId);
    const member = (yield* query(
      (db) =>
        db
          .select({ role: projectCollaborators.role })
          .from(projectCollaborators)
          .where(and(eq(projectCollaborators.projectId, projectId), matchCondition))
          .limit(1),
      "collab.checkMember",
    ))[0];
    if (member?.role !== "editor") {
      return null;
    }
    return { userId: verified.userId, email };
  }).pipe(Effect.withSpan("collab.authorize"));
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
    if (!projectId) {
      rejectUpgrade(socket, 400, "Bad Request");
      return;
    }

    const clientIp = extractClientIp(req);
    const isTunnelGuest = isDev && isGuestTunnelRequest(req);
    Effect.runFork(
      authorizeConnection(projectId, token, clientIp, isTunnelGuest).pipe(
        Effect.match({
          onSuccess: (authUser) => {
            if (!authUser) {
              rejectUpgrade(socket, 403, "Forbidden");
              return;
            }
            wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
              const sessionId = randomUUID();
              const room = registry.getOrCreate(projectId);
              const send = (message: unknown) => {
                if (ws.readyState === ws.OPEN) {
                  ws.send(JSON.stringify(message));
                }
              };

              ws.on("message", (data) => {
                const raw = typeof data === "string" ? data : Buffer.isBuffer(data) ? data.toString("utf8") : "";
                if (raw) {
                  Effect.runFork(
                    authorizeConnection(projectId, token, clientIp, isTunnelGuest).pipe(
                      Effect.match({
                        onSuccess: (currentUser) => {
                          if (!currentUser) {
                            ws.close(1008, "Project edit access is required.");
                            return;
                          }
                          room.handleRawMessage(sessionId, currentUser, raw, send);
                        },
                        onFailure: () => ws.close(1008, "Could not verify project access."),
                      }),
                    ),
                  );
                }
              });
              ws.on("close", () => {
                room.leave(sessionId);
                registry.deleteIfEmpty(projectId);
              });
              ws.on("error", () => {
                room.leave(sessionId);
                registry.deleteIfEmpty(projectId);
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
