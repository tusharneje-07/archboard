import { and, eq, or, sql } from "drizzle-orm";
import { Effect } from "effect";

import { query } from "../api/_db.js";
import { devUserEmail, devUserId, isDev, setRuntimeEnv, workosApiBaseUrl } from "../api/_env.js";
import fonts from "../api/_fonts.js";
import livePresentation from "../api/_live-presentation.js";
import profile from "../api/_profile.js";
import projectCollaborators from "../api/_project-collaborators.js";
import projectShare from "../api/_project-share.js";
import projects from "../api/_projects.js";
import { projectCollaborators as collaboratorsTable, projects as projectsTable } from "../api/_schema.js";
import viewArchboardDig from "../api/_view-archboard-dig.js";
import { resolveWorkOSUserEmail, verifyUser } from "../api/_workos-user.js";
import workspaces from "../api/_workspaces.js";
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

function authorizeCollabWebSocket(projectId: string, token: string) {
  return Effect.gen(function* () {
    if (isDev) {
      return { userId: devUserId, email: devUserEmail };
    }
    const syntheticReq = {
      method: "GET",
      url: "/api/collab/ws",
      headers: { authorization: token ? `Bearer ${token}` : "" },
    };
    const verified = yield* verifyUser(syntheticReq);
    const email =
      verified.email?.trim().toLowerCase() || (yield* resolveWorkOSUserEmail(workosApiBaseUrl, verified.userId)) || "";

    const project = (yield* query(
      (db) =>
        db
          .select({ id: projectsTable.id, userId: projectsTable.userId })
          .from(projectsTable)
          .where(eq(projectsTable.id, projectId))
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
      ? or(eq(collaboratorsTable.userId, verified.userId), sql`lower(${collaboratorsTable.email}) = ${email}`)
      : eq(collaboratorsTable.userId, verified.userId);
    const member = (yield* query(
      (db) =>
        db
          .select({ role: collaboratorsTable.role })
          .from(collaboratorsTable)
          .where(and(eq(collaboratorsTable.projectId, projectId), matchCondition))
          .limit(1),
      "collab.checkMember",
    ))[0];
    if (member?.role !== "editor") {
      return null;
    }
    return { userId: verified.userId, email };
  }).pipe(
    Effect.catch(() => Effect.succeed("unauthorized" as const)),
    Effect.withSpan("collab.authorize"),
  );
}

async function handleCollabWebSocket(request: Request, env: WorkerEnv): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected WebSocket upgrade.", { status: 426 });
  }
  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId")?.trim() ?? "";
  const token = url.searchParams.get("token")?.trim() ?? "";
  if (!projectId) {
    return new Response("Missing projectId.", { status: 400 });
  }
  const authUser = await Effect.runPromise(authorizeCollabWebSocket(projectId, token));
  if (authUser === "unauthorized") {
    return new Response("Unauthorized.", { status: 401 });
  }
  if (!authUser) {
    return new Response("Forbidden.", { status: 403 });
  }

  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.set("x-archboard-user-id", authUser.userId);
  forwardedHeaders.set("x-archboard-user-email", authUser.email);
  const stub = env.PROJECT_ROOMS.get(env.PROJECT_ROOMS.idFromName(projectId));
  return stub.fetch(new Request(request.url, { headers: forwardedHeaders }));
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
      return runApiHandler(selected, request, `/api/${route}${search}`);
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
