import { resolve as resolvePath } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { environment, workosClientId } from "./api/env.js";
import livePresentationApi from "./api/live-presentation";
import profileApi from "./api/profile";
import projectShareApi from "./api/project-share";
import projectsApi from "./api/projects";
import viewArchboardDig from "./api/view-archboard-dig";
import { startChatGPTCallbackServer } from "./scripts/chatgpt-callback-server.mjs";

function viewArchboardDigDevApi(): Plugin {
  return {
    name: "view-archboard-dig-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [pathname = ""] = (req.url ?? "").split("?");
        if (pathname !== "/view-archboard-dig" && pathname !== "/view-archboard-dig/") return next();
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Content-Type, Authorization, X-Auth-Token, Accept, Origin, X-Requested-With",
        );
        res.setHeader("Access-Control-Max-Age", "86400");
        if (req.method === "OPTIONS" || req.method === "PUT") {
          await viewArchboardDig(req as never, res as never);
          return;
        }
        next();
      });
    },
  };
}

function profileDevApi(): Plugin {
  return {
    name: "profile-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [pathname = ""] = (req.url ?? "").split("?");
        if (!/^\/([a-f0-9]{32})\/profile\/?$/.test(pathname)) return next();
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Archboard-Email");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
        await profileApi(req as never, res as never);
      });
    },
  };
}

function projectsDevApi(): Plugin {
  return {
    name: "projects-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [pathname = ""] = (req.url ?? "").split("?");
        if (pathname !== "/api/projects") return next();
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
        await projectsApi(req as never, res as never);
      });
    },
  };
}
function projectShareDevApi(): Plugin {
  return {
    name: "project-share-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [pathname = ""] = (req.url ?? "").split("?");
        if (
          pathname !== "/api/project-share" &&
          !/^\/[a-f0-9]{32}\/live\/img\/(svg|png)\/[^/]+\.(svg|png)\/?$/.test(pathname)
        )
          return next();
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
        await projectShareApi(req as never, res as never);
      });
    },
  };
}

function livePresentationDevApi(): Plugin {
  return {
    name: "live-presentation-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [pathname = ""] = (req.url ?? "").split("?");
        const isSettings = pathname === "/api/live-presentation";
        const isPage = /^\/live\/presentation\/[^/]+\/?$/.test(pathname);
        if (!isSettings && !isPage) return next();
        const wantsJson =
          String(req.headers.accept ?? "").includes("application/json") || (req.url ?? "").includes("response=json");
        if (isPage && req.method === "GET" && !wantsJson) return next();
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        await livePresentationApi(req as never, res as never);
      });
    },
  };
}

function chatgptCallbackDevServer(): Plugin {
  let callback: Awaited<ReturnType<typeof startChatGPTCallbackServer>> = null;
  const handle = (
    req: { url?: string | undefined },
    res: { setHeader: (name: string, value: string) => void; end: (body: string) => void },
    next: () => void,
  ) => {
    if (!(req.url ?? "").startsWith("/__archboard/chatgpt-callback")) return next();
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(callback ? callback.readStatus() : { available: false, redirectUri: null, callback: null }));
  };
  const start = async () => {
    callback = await startChatGPTCallbackServer();
    if (callback) console.info(`[ChatGPT sign-in] callback listening at ${callback.redirectUri}`);
    else console.warn("[ChatGPT sign-in] no free callback port (1456-1460); sign-in will ask for the redirect URL");
  };
  return {
    name: "archboard-chatgpt-callback",
    async configureServer(server) {
      await start();
      server.middlewares.use((req, res, next) => handle(req, res, next));
      server.httpServer?.once("close", () => {
        void callback?.close();
      });
    },
    async configurePreviewServer(server) {
      await start();
      server.middlewares.use((req, res, next) => handle(req, res, next));
      server.httpServer?.once("close", () => {
        void callback?.close();
      });
    },
  };
}

export default defineConfig(() => {
  return {
    define: {
      "import.meta.env.ENVIRONMENT": JSON.stringify(environment),
      ...(workosClientId ? { "import.meta.env.ARCHBOARD_WORKOS_CLIENT_ID": JSON.stringify(workosClientId) } : {}),
    },
    resolve: {
      alias: {
        "@": resolvePath(process.cwd(), "src"),
      },
    },
    plugins: [
      react(),
      viewArchboardDigDevApi(),
      projectsDevApi(),
      profileDevApi(),
      projectShareDevApi(),
      livePresentationDevApi(),
      chatgptCallbackDevServer(),
    ],
    build: { sourcemap: true },
  };
});
