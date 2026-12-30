import { mkdir, writeFile } from "node:fs/promises";
import { resolve as resolvePath } from "node:path";

import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite-plus";
import { defineConfig, lazyPlugins } from "vite-plus";

import { environment, workosClientId } from "./api/_env.js";
import fontsApi from "./api/_fonts";
import livePresentationApi from "./api/_live-presentation";
import profileApi from "./api/_profile";
import projectCollaboratorsApi from "./api/_project-collaborators";
import projectShareApi from "./api/_project-share";
import projectsApi from "./api/_projects";
import viewArchboardDig from "./api/_view-archboard-dig";
import workspacesApi from "./api/_workspaces";
import { attachCollaborationWebSocket } from "./api/collaboration/dev-ws-server";
import { generatedDiagramSkill } from "./src/lib/diagramContract.ts";
import { logger } from "./src/lib/logger";
import { startChatGPTCallbackServer } from "./tools/chatgpt-callback-server";

function syncDiagramSkill(): Plugin {
  return {
    name: "archboard-sync-diagram-skill",
    async buildStart() {
      await mkdir("public/skills", { recursive: true });
      const content = generatedDiagramSkill();
      await Promise.all([
        writeFile("public/SKILL.md", content),
        writeFile("public/skills/archboard-diagram-0.0.2v.md", content),
      ]);
    },
  };
}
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
          if (pathname !== "/api/projects" && pathname !== "/api/skills") {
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
function workspacesDevApi(): Plugin {
  return {
    name: "workspaces-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          if (pathname !== "/api/workspaces") {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
          res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
          await workspacesApi(req, res);
        })().catch(next);
      });
    },
  };
}
function projectCollaboratorsDevApi(): Plugin {
  return {
    name: "project-collaborators-dev-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const [pathname = ""] = (req.url ?? "").split("?");
          if (pathname !== "/api/project-collaborators") {
            return next();
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
          res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
          await projectCollaboratorsApi(req, res);
        })().catch(next);
      });
    },
  };
}
function collaborationDevWs(): Plugin {
  return {
    name: "collaboration-dev-ws",
    configureServer(server) {
      if (!server.httpServer) {
        return;
      }
      const detach = attachCollaborationWebSocket(server.httpServer);
      server.httpServer.on("close", detach);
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
  const serverConfig = environment === "dev" ? { allowedHosts: true as const } : {};
  return {
    staged: {
      "*": "vp check --fix",
    },
    fmt: {
      printWidth: 120,
      tabWidth: 2,
      singleQuote: false,
      trailingComma: "all",
      sortImports: {},
      sortTailwindcss: { stylesheet: "src/styles/tailwind.css" },
      ignorePatterns: [
        "**/dist/**",
        "**/coverage/**",
        "**/build/**",
        "**/.vite/**",
        ".wrangler/**",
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
        ".wrangler/**",
        ".vercel/**",
        "api/mcp-app.html",
      ],
      overrides: [
        {
          files: ["**/*.{ts,tsx,mts,cts}"],
          rules: {
            "typescript/no-explicit-any": "error",
            "typescript/no-non-null-assertion": "error",
            "archboard/no-casting-wrappers": "error",
          },
        },
        {
          files: ["src/**/*.{ts,tsx}", "api/**/*.ts"],
          rules: {
            "archboard/no-component-stylesheets": "error",
          },
        },
        {
          files: ["src/**/*.tsx"],
          rules: {
            "archboard/no-raw-choice-controls": "error",
            "archboard/no-static-inline-styles": "error",
          },
        },
      ],
      jsPlugins: [
        { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
        "oxlint-tailwindcss",
        { name: "archboard", specifier: "./tools/oxlint-archboard-plugin.ts" },
      ],
      settings: { tailwindcss: { entryPoint: "src/styles/tailwind.css" } },
      rules: {
        "vite-plus/prefer-vite-plus-imports": "error",
        // DOM hooks referenced by arbitrary variants, canvas interactions and React Flow.
        "tailwindcss/no-unknown-classes": [
          "error",
          {
            allowlist: [
              "app-error",
              "app-shell",
              "assistant-shape-picking",
              "auth-shell",
              "canvas-stage",
              "diagram-node",
              "is-selected",
              "line-face",
              "presentation-flow",
              "presentation-shell",
              "profile-page",
              "project-home",

              "active",
              "assistant-attachment",
              "assistant-chatgpt-heading",
              "assistant-compose",
              "assistant-config-chevron",
              "assistant-config-icon",
              "assistant-config-item",
              "assistant-custom-api-fields",
              "assistant-message",
              "assistant-provider-role",
              "assistant-provider-section",
              "assistant-provider-use",
              "assistant-settings",
              "assistant-settings-heading",
              "assistant-settings-note",
              "assistant-thread",
              "assistant-tool-card",
              "assistant-tool-result",
              "auth-showcase",
              "brand-mark",
              "canvas-history-buttons",
              "canvas-navigation-button",
              "code-fullscreen-head",
              "code-panel-head",
              "collapsed",
              "color-alpha",
              "color-gradient-picker",
              "color-gradient-stops",
              "color-hue",
              "color-picker",
              "color-popover",
              "color-row-gradient",
              "color-row-solid",
              "color-surface",
              "diagram-reference-layer",
              "drag-active",
              "drag-over",
              "drawing",
              "drop-ready",
              "edge-hit-area",
              "edge-label",
              "error",
              "export-dialog",
              "export-margin",
              "export-tabs",
              "field",
              "font-picker-section",
              "helper",
              "home-context-menu",
              "home-header",
              "home-intro",
              "icon-store-status",
              "image",
              "image-media",
              "image-node",
              "import-dialog",
              "inspector-content",
              "inspector-scroll",
              "inspector-tabs",
              "is-collapsed",
              "is-drag-active",
              "is-dragging",
              "is-open",
              "is-selecting",
              "is-transparent",
              "laser-active",
              "layer-caret",
              "layer-children",
              "layer-kind-icon",
              "layer-node",
              "layers-float-list",
              "live-share-panel",
              "node-copy",
              "nodrag",
              "nopan",
              "noun-project-ai-icon",
              "nowheel",
              "over",
              "panel-heading",
              "panel-resizer",
              "pencil-style-options",
              "presentation-thickness",
              "presentation-tools",
              "profile-assistant-settings",
              "profile-identity-card",
              "profile-menu-wrap",
              "profile-settings-section",
              "profile-token-heading",
              "profile-token-value",
              "project-card",
              "project-dialog",
              "project-dialog-backdrop",
              "project-grid",
              "project-loading-card",
              "saved",
              "section-label",
              "segmented",
              "selected",
              "selection-toolbar",
              "settings-header",
              "settings-page",
              "settings-theme-control",
              "settings-token-card",
              "shape-context-menu",
              "share-panel",
              "space-held",
              "ui-slider",
              "ui-slider-thumb",
              "workspace",
              "workspace-menu-left-controls",
              "workspace-menu-popover-project",
              "workspace-popup",
              "workspace-popup-body",
            ],
          },
        ],
        "tailwindcss/no-conflicting-classes": "error",
      },
      options: {
        reportUnusedDisableDirectives: "error",
        typeAware: true,
        typeCheck: true,
      },
    },
    define,
    resolve: {
      alias: {
        "@": resolvePath(process.cwd(), "src"),
      },
    },
    server: serverConfig,
    plugins: lazyPlugins(() => [
      syncDiagramSkill(),
      tailwindcss(),
      react(),
      viewArchboardDigDevApi(),
      projectsDevApi(),
      workspacesDevApi(),
      projectCollaboratorsDevApi(),
      collaborationDevWs(),
      fontsDevApi(),
      profileDevApi(),
      projectShareDevApi(),
      livePresentationDevApi(),
      chatgptCallbackDevServer(),
    ]),
    build: { sourcemap: true },
  };
});
