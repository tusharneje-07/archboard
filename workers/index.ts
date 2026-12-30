import { Effect } from "effect";

import { authorizeCollabUser } from "../api/_access.js";
import { setRuntimeEnv } from "../api/_env.js";
import fonts from "../api/_fonts.js";
import livePresentation from "../api/_live-presentation.js";
import profile from "../api/_profile.js";
import projectCollaborators from "../api/_project-collaborators.js";
import projectShare from "../api/_project-share.js";
import projects from "../api/_projects.js";
import viewArchboardDig from "../api/_view-archboard-dig.js";
import workspaces from "../api/_workspaces.js";
import type { AclSyncEvent } from "../api/collaboration/acl-sync.js";
import { isRecord } from "../src/lib/validation.js";
import { ProjectRoomDurableObject } from "./collaboration/project-room-do.js";
import { runApiHandler } from "./node-adapter.js";
import type { ApiHandler } from "./node-adapter.js";

export { ProjectRoomDurableObject };

type AssetsBinding = {
  fetch(request: Request): Promise<Response>;
};

type DurableObjectStub = {
  fetch(request: Request): Promise<Response>;
};

type DurableObjectId = { toString(): string };

type DurableObjectNamespace = {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
};

export type WorkerEnv = {
  ASSETS: AssetsBinding;
  PROJECT_ROOMS: DurableObjectNamespace;
  ENVIRONMENT?: string;
  PROD_TEST_WORKOS_CLIENT_ID?: string;
  PROD_TEST_WORKOS_API_KEY?: string;
  STAGE_WORKOS_CLIENT_ID?: string;
  STAGE_WORKOS_API_KEY?: string;
  TURSO_DATABASE_URL?: string;
  TURSO_AUTH_TOKEN?: string;
};

const apiHandlers = {
  fonts,
  "live-presentation": livePresentation,
  profile,
  "project-collaborators": projectCollaborators,
  "project-share": projectShare,
  projects,
  skills: projects,
  "view-archboard-dig": viewArchboardDig,
  workspaces,
} satisfies Record<string, ApiHandler>;

function syncEnvToProcess(env: WorkerEnv): void {
  setRuntimeEnv({
    ENVIRONMENT: env.ENVIRONMENT,
    PROD_TEST_WORKOS_CLIENT_ID: env.PROD_TEST_WORKOS_CLIENT_ID,
    PROD_TEST_WORKOS_API_KEY: env.PROD_TEST_WORKOS_API_KEY,
    STAGE_WORKOS_CLIENT_ID: env.STAGE_WORKOS_CLIENT_ID,
    STAGE_WORKOS_API_KEY: env.STAGE_WORKOS_API_KEY,
    TURSO_DATABASE_URL: env.TURSO_DATABASE_URL,
    TURSO_AUTH_TOKEN: env.TURSO_AUTH_TOKEN,
  });
}

function wantsJson(request: Request): boolean {
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("application/json");
}

function serveIndexHtml(request: Request, env: WorkerEnv): Promise<Response> {
  const indexUrl = new URL("/index.html", request.url);
  return env.ASSETS.fetch(new Request(indexUrl.toString(), { method: "GET" }));
}

async function handleCollabWebSocket(request: Request, env: WorkerEnv): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected WebSocket upgrade.", { status: 426 });
  }
  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId")?.trim() ?? "";
  const token = url.searchParams.get("token")?.trim() ?? "";
  const shareToken = url.searchParams.get("share")?.trim() ?? "";
  const guestId = url.searchParams.get("guest")?.trim() ?? "";
  if (!projectId) {
    return new Response("Missing projectId.", { status: 400 });
  }
  const authUser = await Effect.runPromise(
    authorizeCollabUser({ projectId, token, shareToken, guestId }).pipe(
      Effect.catch(() => Effect.succeed("unauthorized" as const)),
    ),
  );
  if (authUser === "unauthorized") {
    return new Response("Unauthorized.", { status: 401 });
  }
  if (!authUser) {
    return new Response("Forbidden.", { status: 403 });
  }

  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.set("x-archboard-user-id", authUser.userId);
  forwardedHeaders.set("x-archboard-user-email", authUser.email);
  forwardedHeaders.set("x-archboard-user-role", authUser.role);
  forwardedHeaders.set("x-archboard-is-guest", authUser.isGuest ? "1" : "0");
  if (authUser.linkRole) {
    forwardedHeaders.set("x-archboard-link-role", authUser.linkRole);
    forwardedHeaders.set("x-archboard-fallback-role", authUser.fallbackRole ?? "none");
  }
  if (authUser.name) {
    forwardedHeaders.set("x-archboard-user-name", authUser.name);
  }
  const stub = env.PROJECT_ROOMS.get(env.PROJECT_ROOMS.idFromName(projectId));
  return stub.fetch(new Request(request.url, { headers: forwardedHeaders }));
}

async function syncCollaboratorAclToRoom(request: Request, response: Response, env: WorkerEnv): Promise<void> {
  if (!response.ok || (request.method !== "POST" && request.method !== "PATCH" && request.method !== "DELETE")) {
    return;
  }
  try {
    const rawBody: unknown = await request.json();
    const rawResult: unknown = await response.json();
    if (!isRecord(rawBody) || !isRecord(rawResult)) {
      return;
    }
    const projectId = typeof rawBody.projectId === "string" ? rawBody.projectId : "";
    if (!projectId) {
      return;
    }
    const stub = env.PROJECT_ROOMS.get(env.PROJECT_ROOMS.idFromName(projectId));
    const notify = (event: AclSyncEvent) =>
      stub.fetch(
        new Request("https://archboard.internal/internal/acl-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(event),
        }),
      );

    if (request.method === "POST" && rawBody.action === "link" && isRecord(rawResult.link)) {
      if (rawResult.link.enabled === false || rawBody.regenerate === true) {
        await notify({ kind: "revoke_link" });
      } else if (rawResult.link.role === "viewer" || rawResult.link.role === "editor") {
        await notify({ kind: "link_role", role: rawResult.link.role });
      }
      return;
    }
    if (request.method === "DELETE" && rawResult.deleted === true && typeof rawResult.revokedUserId === "string") {
      await notify({ kind: "revoke_user", userId: rawResult.revokedUserId });
      return;
    }
    if (isRecord(rawResult.collaborator)) {
      const targetUserId = rawResult.collaborator.userId;
      const targetRole = rawResult.collaborator.role;
      if (typeof targetUserId === "string" && (targetRole === "viewer" || targetRole === "editor")) {
        await notify({ kind: "user_role", userId: targetUserId, role: targetRole });
      }
    }
  } catch {
    // Non-fatal: every message re-checks current authorization before the room handles it.
  }
}

let mcpHandlerPromise: Promise<(request: Request) => Promise<Response>> | undefined;

function getMcpFetchHandler(env: WorkerEnv) {
  mcpHandlerPromise ??= import("../api/_mcp.js").then(({ createArchboardMcpFetchHandler }) => {
    const handler = createArchboardMcpFetchHandler({
      async loadHtml() {
        const res = await env.ASSETS.fetch(new Request("https://archboard.local/mcp-app.html"));
        if (!res.ok) {
          throw new Error(`MCP App HTML asset could not be loaded (${res.status}).`);
        }
        return res.text();
      },
    });
    return (request: Request) => handler.fetch(request);
  });
  return mcpHandlerPromise;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    syncEnvToProcess(env);
    const url = new URL(request.url);
    const { pathname, search } = url;

    // 1. Live collaboration WebSocket (Durable Object)
    if (pathname === "/api/collab/ws") {
      return handleCollabWebSocket(request, env);
    }

    // 2. MCP HTTP endpoint (Web Standard handler)
    if (pathname === "/api/mcp" || pathname === "/api/mcp/") {
      const mcpFetch = await getMcpFetchHandler(env);
      return mcpFetch(request);
    }

    // 3. API routes: /api/<route>
    if (pathname.startsWith("/api/")) {
      const route = pathname.slice("/api/".length).replace(/\/+$/, "");
      const selected = Object.entries(apiHandlers).find(([name]) => name === route)?.[1];
      if (!selected) {
        return Response.json({ ok: false, error: "API route not found." }, { status: 404 });
      }
      const response = await runApiHandler(
        selected,
        route === "project-collaborators" ? request.clone() : request,
        `/api/${route}${search}`,
      );
      if (route === "project-collaborators") {
        await syncCollaboratorAclToRoom(request, response.clone(), env);
      }
      return response;
    }

    // 4. Public presentation links: /live/presentation/<shareId>
    const presentationMatch = pathname.match(/^\/live\/presentation\/(.+)$/);
    if (presentationMatch?.[1]) {
      if (wantsJson(request) || request.method === "OPTIONS" || request.method === "POST") {
        const params = new URLSearchParams(search);
        params.set("shareId", decodeURIComponent(presentationMatch[1]));
        return runApiHandler(livePresentation, request, `/api/live-presentation?${params.toString()}`);
      }
      return serveIndexHtml(request, env);
    }

    // 5. Uploaded diagram viewer: /view-archboard-dig
    if (pathname === "/view-archboard-dig" || pathname === "/view-archboard-dig/") {
      if (request.method === "GET" && !wantsJson(request)) {
        return serveIndexHtml(request, env);
      }
      return runApiHandler(viewArchboardDig, request, `/api/view-archboard-dig${search}`);
    }

    // 6. Public SVG/PNG share images: /<profileHash>/live/img/(svg|png)/<filename>
    const imageShareMatch = pathname.match(/^\/([a-f0-9]{32})\/live\/img\/(svg|png)\/(.+)\.(svg|png)$/);
    if (imageShareMatch?.[1] && imageShareMatch[2] && imageShareMatch[3] && imageShareMatch[4]) {
      const params = new URLSearchParams(search);
      params.set("profileHash", imageShareMatch[1]);
      params.set("format", imageShareMatch[2]);
      params.set("filename", `${imageShareMatch[3]}.${imageShareMatch[4]}`);
      return runApiHandler(projectShare, request, `/api/project-share?${params.toString()}`);
    }

    // 7. Public profile endpoint: /<profileHash>/profile
    const profileMatch = pathname.match(/^\/([a-f0-9]{32})\/profile\/?$/);
    if (profileMatch?.[1]) {
      const params = new URLSearchParams(search);
      params.set("profileHash", profileMatch[1]);
      return runApiHandler(profile, request, `/api/profile?${params.toString()}`);
    }

    // 8. Static assets & SPA fallback
    return env.ASSETS.fetch(request);
  },
};
