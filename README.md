# Archboard

[![CI](https://github.com/tusharneje-07/archboard/actions/workflows/ci.yml/badge.svg)](https://github.com/tusharneje-07/archboard/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Archboard is an agent-first browser application for creating, editing, presenting, and exporting system architecture diagrams.

Try Archboard: [archboard-iota.vercel.app](https://archboard-iota.vercel.app/)

## 02. Overview

Archboard is designed for engineers, teams, and coding agents who need dense technical diagrams without losing control of layout, labels, connections, or presentation quality. It combines a React and TypeScript interface with React Flow for the canvas, Zustand for editor state, Vite for development and builds, and local API handlers for integrations.

The local development mode is the primary focus of this README. Projects and editor state are available locally through browser storage and the development database, making it easy to build and test diagrams without external service configuration.

Agent-generated diagrams are a first-class workflow. The root [`SKILL.md`](SKILL.md) is the authoritative Archboard diagram contract: it defines the JSON shape schema, semantic edge direction, handles, routes, Frames, styling, validation rules, and generation constraints. The editor import path and MCP renderer are built to consume that contract.

## 03. Features

- Drag-and-drop or click-to-place rectangles, rounded rectangles, ellipses, diamonds, text, images, lines, and Frames.
- Move and resize nodes, snap, pan, zoom, fit to screen, minimize panels, and inspect layers.
- Four-sided and configurable connection points with straight, orthogonal, and free routing.
- Connector labels, arrows, dashed lines, stroke controls, and per-object appearance settings.
- Twenty-one built-in color themes plus custom fill, border, text, opacity, typography, radius, and padding controls.
- Plain text, sanitized formatted HTML, images, tables, and safe HTTP/HTTPS embeds in shape content.
- JSON import/export, editable diagram JSON, PNG/SVG export, clipboard PNG copy, undo/redo, and keyboard editing actions.
- Presentation mode with persisted project dimensions and optional live presentation sharing.
- Local project persistence, workspace management, project sharing, and presentation views.
- Agent-first diagram generation through the canonical `SKILL.md` contract and the MCP `archboard://skill` resource.
- An unauthenticated MCP endpoint for validating and rendering architecture diagrams as PNG, JPG, SVG, or JSON artifacts.
- MCP Apps support for inline diagram viewing in compatible ChatGPT/MCP hosts, with a `Download PNG` control; the tool still returns its raw PNG image content for clients without an inline app surface.

## 04. Quick Start

### Prerequisites

- Node.js LTS
- pnpm 12.14.0

### Local development

Install dependencies:

```bash
pnpm install --frozen-lockfile
```

Create a local `.env` file:

```text
ENVIRONMENT=dev
```

Start the development server:

```bash
pnpm run dev
```

Open the local URL printed by Vite, normally `http://localhost:5173`.

## 05. Usage

1. Start Archboard with `pnpm run dev` and open the Vite URL.
2. Create a project or open an existing project from the workspace.
3. Add shapes from the Shapes panel, connect them on the canvas, and edit content and appearance in the inspector.
4. Use the project toolbar to import/export JSON, copy or export an image, or open presentation mode.
5. Continue working locally; projects are saved in the browser and development storage for the local workspace.

### Agent-first diagram workflow

Before an agent generates Archboard JSON, it should read [`SKILL.md`](SKILL.md) and follow its complete node and edge contract. The file is authoritative for:

- Valid node and edge properties
- Semantic `source` and `target` direction
- Connection-point handles and target-handle IDs
- Straight, orthogonal, and free routing
- Frame parent-child relationships
- Styling, images, labels, validation, and layout rules

MCP clients must read the `archboard://skill` resource before calling `generate_architecture_diagram`. The distributable plugin bundles the same workflow skill, so users do not upload `SKILL.md` manually. Strict validation is enabled by default so inaccurate geometry returns a repair report instead of a misleading artifact. Compatible ChatGPT/MCP Apps hosts can display the returned PNG inline through the `ui://archboard/diagram.html` resource and offer `Download PNG`; clients without MCP Apps support continue to receive the ordinary raw PNG image content from the tool.

Run the local MCP renderer separately when an MCP client needs a local endpoint:

```bash
pnpm run mcp:dev
```

The local MCP endpoint is `http://127.0.0.1:3000/api/mcp` by default.

## 06. Project Structure

```text
archboard/
├── api/                         # Local API handlers and artifact renderers
│   ├── mcp.ts                   # MCP server, ui:// resource, and artifact renderer
│   ├── mcp-app.html             # Generated MCP Apps inline viewer bundle
│   ├── projects.ts              # Project persistence
│   ├── profile.ts               # Profile endpoints
│   └── view-archboard-dig.ts    # Diagram upload and presentation API
├── public/                      # Logos, fonts, and static assets
├── scripts/                     # Local MCP and ChatGPT callback helpers
├── src/
│   ├── app/                     # React entry point and route-level application
│   ├── components/              # Shared UI and rich-content rendering
│   ├── features/auth/           # Local session bridge
│   ├── features/diagram/        # Diagram models, nodes, edges, compression, themes
│   ├── features/editor/         # Canvas editor, inspector, import/export, tools
│   ├── features/presentation/   # Static and live presentation views
│   ├── features/projects/       # Project screens, API, and browser persistence
│   └── styles/                  # Application styles and fonts
├── tests/                       # API and MCP tests
├── .github/workflows/ci.yml     # GitHub Actions verification workflow
├── vite.config.ts               # Vite+ lint/format, build, and local API middleware
├── SKILL.md                     # Diagram JSON generation contract
└── view-archboar-dig-doc.md     # Upload and presentation API reference
```

Generated and local-only data includes `dist/` for Vite output, `dev.db` for the development database, browser localStorage for cached projects, and `.env` for local configuration. These paths are excluded from version control where appropriate.

## 07. Development and Testing

Use Node.js 24.11+ (the project pins 24.24.0 in `.node-version`); Vite+ also supports Node 22.18+ on the 22.x line and Node 26+. The project-local Vite+ CLI is installed by `pnpm install --frozen-lockfile`; a global `vp` installation is optional.

Lint and formatting settings live in [vite.config.ts](vite.config.ts). The [Cloudflare preset](https://github.com/cloudflare/oxlint-config) supplies error-level rules, including type-aware checks. `pnpm run typecheck` separately checks every TypeScript project reference. The isolated [vitest.config.ts](vitest.config.ts) keeps browser API middleware and sign-in callback listeners out of Node tests.

Regenerate the bundled MCP Apps viewer after changing its source, then run its focused tests:

```bash
pnpm run build:mcp-app
npm test -- tests/api/mcp-app.test.ts
```

Run the complete local verification pipeline:

```bash
pnpm run verify
```

The verification pipeline runs Vite+ formatting and Cloudflare Oxlint checks, the full TypeScript project build, Vitest, and the Vite+ application build. Individual commands are available when a narrower check is needed:

```bash
pnpm run check          # Vite+ lint and formatting checks
pnpm run lint           # Cloudflare Oxlint rules through Vite+
pnpm run typecheck      # TypeScript project references
npm test               # Vitest test suite
pnpm run test:watch     # Watch tests while editing
pnpm run build          # TypeScript check and production bundle
pnpm run lint:fix       # Apply lint fixes and formatting
pnpm run format         # Format supported source files
pnpm run format:check   # Check formatting without writing
pnpm run preview        # Preview the production bundle
```

GitHub Actions runs `pnpm install --frozen-lockfile` and `pnpm run verify` for pushes and pull requests using Node.js 24 on Ubuntu.

## 08. Documentation

- [`SKILL.md`](SKILL.md) — diagram JSON contract for imports and MCP-generated diagrams.
- [`AGENTS.md`](AGENTS.md) — repository development constraints and release-versioning rules.
- [`package.json`](package.json) — scripts and dependency manifest.
- [`CI workflow`](.github/workflows/ci.yml) — automated verification configuration.

## 09. Contributing

Contributions are welcome. Keep changes focused on Archboard's diagram-editing and presentation workflow, avoid committing credentials or generated data, update documentation when behavior changes, and run `pnpm run verify` before opening a pull request.

## 10. License

Archboard is licensed under the [MIT License](LICENSE).
