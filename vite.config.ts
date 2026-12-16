import { resolve as resolvePath } from "node:path";

import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite-plus";
import { defineConfig, lazyPlugins } from "vite-plus";

import { environment, workosClientId } from "./api/env.js";
import fontsApi from "./api/fonts";
import livePresentationApi from "./api/live-presentation";
import profileApi from "./api/profile";
import projectShareApi from "./api/project-share";
import projectsApi from "./api/projects";
import skillsApi from "./api/skills";
import viewArchboardDig from "./api/view-archboard-dig";
import { startChatGPTCallbackServer } from "./scripts/chatgpt-callback-server.mjs";
import { logger } from "./scripts/logger.mjs";

function viewArchboardDigDevApi(): Plugin {
  return {
    name: "view-archboard-dig-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          if (pathname !== "/view-archboard-dig" && pathname !== "/view-archboard-dig/") {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
          res.setHeader(
            "Access-Control-Allow-Headers",
            "Content-Type, Authorization, X-Auth-Token, Accept, Origin, X-Requested-With",
          );
          res.setHeader("Access-Control-Max-Age", "86400");
          if (req.method === "OPTIONS" || req.method === "PUT") {
            await viewArchboardDig(req, res);
            return;
          }
          next();
        })().catch(next);
      });
    },
  };
}

function profileDevApi(): Plugin {
  return {
    name: "profile-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          if (!/^\/([a-f0-9]{32})\/profile\/?$/.test(pathname)) {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Archboard-Email");
          res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
          await profileApi(req, res);
        })().catch(next);
      });
    },
  };
}

function projectsDevApi(): Plugin {
  return {
    name: "projects-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          if (pathname !== "/api/projects") {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
          res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
          await projectsApi(req, res);
        })().catch(next);
      });
    },
  };
}
function skillsDevApi(): Plugin {
  return {
    name: "skills-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          if (pathname !== "/api/skills") {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
          res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
          await skillsApi(req, res);
        })().catch(next);
      });
    },
  };
}
function fontsDevApi(): Plugin {
  return {
    name: "fonts-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          if (pathname !== "/api/fonts") {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
          res.setHeader("Access-Control-Allow-Headers", "Content-Type");
          if (req.method === "OPTIONS") {
            res.statusCode = 204;
            res.end();
            return;
          }
          await fontsApi(req, res);
        })().catch(next);
      });
    },
  };
}
function projectShareDevApi(): Plugin {
  return {
    name: "project-share-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          if (
            pathname !== "/api/project-share" &&
            !/^\/[a-f0-9]{32}\/live\/img\/(svg|png)\/[^/]+\.(svg|png)\/?$/.test(pathname)
          ) {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
          res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
          await projectShareApi(req, res);
        })().catch(next);
      });
    },
  };
}

function livePresentationDevApi(): Plugin {
  return {
    name: "live-presentation-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          const isSettings = pathname === "/api/live-presentation";
          const isPage = /^\/live\/presentation\/[^/]+\/?$/.test(pathname);
          if (!isSettings && !isPage) {
            return next();
          }
          const wantsJson =
            String(req.headers.accept ?? "").includes("application/json") || (req.url ?? "").includes("response=json");
          if (isPage && req.method === "GET" && !wantsJson) {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept");
          res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
          await livePresentationApi(req, res);
        })().catch(next);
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
    if (!(req.url ?? "").startsWith("/__archboard/chatgpt-callback")) {
      return next();
    }
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(callback ? callback.readStatus() : { available: false, redirectUri: null, callback: null }));
  };
  const start = async () => {
    callback = await startChatGPTCallbackServer();
    if (callback) {
      logger.info(`[ChatGPT sign-in] callback listening at ${callback.redirectUri}`);
    } else {
      logger.warn("[ChatGPT sign-in] no free callback port (1456-1460); sign-in will ask for the redirect URL");
    }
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

type BuildDefinitions = {
  "import.meta.env.ENVIRONMENT": string;
  "import.meta.env.ARCHBOARD_WORKOS_CLIENT_ID"?: string;
};

export default defineConfig(() => {
  const define: BuildDefinitions = {
    "import.meta.env.ENVIRONMENT": JSON.stringify(environment),
  };
  if (workosClientId) {
    define["import.meta.env.ARCHBOARD_WORKOS_CLIENT_ID"] = JSON.stringify(workosClientId);
  }
  return {
    fmt: {
      printWidth: 120,
      tabWidth: 2,
      singleQuote: false,
      trailingComma: "all",
      sortImports: {},
      ignorePatterns: [
        "**/dist/**",
        "**/coverage/**",
        "**/build/**",
        "**/.vite/**",
        ".vercel/**",
        "api/mcp-app.html",
        "**/*.md",
        "**/*.html",
        "**/*.yml",
        "**/*.yaml",
        "**/*.svg",
        "package-lock.json",
      ],
    },
    lint: {
      extends: [cloudflare],
      env: cloudflare.env,
      ignorePatterns: [
        ...cloudflare.ignorePatterns,
        "**/dist/**",
        "**/coverage/**",
        "**/build/**",
        "**/.vite/**",
        ".vercel/**",
        "api/mcp-app.html",
      ],
      overrides: [
        {
          files: ["**/*.{ts,tsx,mts,cts}"],
          rules: { "typescript/no-explicit-any": "error", "typescript/no-non-null-assertion": "error" },
        },
      ],
      jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }, "oxlint-tailwindcss"],
      settings: { tailwindcss: { entryPoint: "src/styles/styles.css" } },
      rules: {
        "vite-plus/prefer-vite-plus-imports": "error",
        // Keep legacy component selectors visible without failing lint during the Tailwind migration.
        "tailwindcss/no-unknown-classes": "warn",
        "tailwindcss/no-conflicting-classes": "warn",
        "tailwindcss/enforce-sort-order": "warn",
      },
      options: { typeAware: true },
    },
    define,
    resolve: {
      alias: {
        "@": resolvePath(process.cwd(), "src"),
      },
    },
    plugins: lazyPlugins(() => [
      tailwindcss(),
      react(),
      viewArchboardDigDevApi(),
      projectsDevApi(),
      skillsDevApi(),
      fontsDevApi(),
      profileDevApi(),
      projectShareDevApi(),
      livePresentationDevApi(),
      chatgptCallbackDevServer(),
    ]),
    build: { sourcemap: true },
  };
});
