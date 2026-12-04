# Archboard

Archboard is a local-first system architecture diagram editor for dense, technical diagrams. It uses React, TypeScript, Vite, React Flow, Zustand, DOMPurify, and html-to-image.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite.

## Development and testing

Run `npm run verify` before handing off changes. It runs Biome checks, the project-wide TypeScript check, Vitest, and the Vite production build. Run `npm run typecheck` on its own to check the app (including tests), API handlers, Vite and Vitest configs, and TypeScript scripts.

`npm test` runs the Vitest characterization tests for diagram normalization, JSON Patch handling, deflate, and legacy Huffman compression. Use `npm run test:watch` while editing. The [CI workflow](.github/workflows/ci.yml) runs `npm ci` and `npm run verify` on pushes and pull requests.

The app-level [ErrorBoundary](src/components/AppErrorBoundary.tsx) shows a reload screen when React catches an error in the app or its auth providers. Reloading can discard unsaved changes.

## Authentication and persistent storage

Configure these values in `.env`:

```text
ENVIRONMENT=dev
STAGE_WORKOS_CLIENT_ID=client_...
STAGE_WORKOS_API_KEY=sk_test_...
PROD_TEST_WORKOS_CLIENT_ID=client_...
PROD_TEST_WORKOS_API_KEY=sk_test_...
TURSO_DATABASE_URL=libsql://your-database.turso.io
TURSO_AUTH_TOKEN=your-turso-auth-token
```

`ENVIRONMENT` is the only application-mode switch:

- `dev`: `npm run dev` uses the local SQLite database and anonymous local auth. WorkOS and Turso are not used.
- `prod`: `npm run dev` uses `PROD_TEST_WORKOS_CLIENT_ID` / `PROD_TEST_WORKOS_API_KEY` and the Turso database. This is the Production-Testing mode used on Vercel.

The selected WorkOS credentials are environment-specific: `dev` selects the Staging `STAGE_*` values and `prod` selects the Production-Testing `PROD_TEST_*` values. Development does not call WorkOS even though the staging credentials may be present for configuration completeness.

For local production-testing, set `ENVIRONMENT=prod` and run `npm run dev`. Configure the Production-Testing WorkOS application to allow `http://localhost:5173/callback` as a redirect URI for this test.

In the WorkOS dashboard configure the relevant callback and origin:

Local development:
- Configure CORS / Allowed web origin: `http://localhost:5173`
- Redirect URI: `http://localhost:5173/callback`
- Initiate login URI: `http://localhost:5173/login`
- Sign-out redirect: `http://localhost:5173`

Production-Testing environment:
- Redirect URI: `https://archboard-iota.vercel.app/callback`
- Initiate login URI: `https://archboard-iota.vercel.app/login`
- Sign-out redirect: `https://archboard-iota.vercel.app/`
- Allowed web origin: `https://archboard-iota.vercel.app`

On Vercel, set `ENVIRONMENT=prod`, `PROD_TEST_WORKOS_CLIENT_ID`, `PROD_TEST_WORKOS_API_KEY`, `TURSO_DATABASE_URL`, and `TURSO_AUTH_TOKEN`. Do not commit `.env` or database credentials.

Authenticated projects are stored in Turso and cached in browser localStorage for offline/UI resilience. Each WorkOS user can create and retain 25 projects on the free tier. The API stores the existing compressed project JSON blob.

## Included

- Drag-and-drop or click-to-place architecture shapes and containers
- Editable text and sanitized HTML content
- Four-sided connection handles, orthogonal/straight routing, labels, arrows, and configurable dashes
- 20 reference-inspired themes plus per-object appearance controls
- React Flow selection, moving, resizing, zooming, panning, snapping, grid, minimap, and fit-to-screen
- LocalStorage autosave, JSON import/export, PNG/SVG export, and keyboard undo/redo/delete
- Stateless unauthenticated MCP endpoint at `/api/mcp` for generating diagram artifacts from ChatGPT or other MCP clients

## Notes

Containers support parent-child positioning in imported/initial diagrams and can be used as system boundaries. For the most reliable grouping workflow, create a container first and place child shapes over its area, then use React Flow's normal multi-selection and movement tools. PNG/SVG export captures the canvas viewport; zoom to fit before exporting for a complete diagram.

## MCP connection

The deployed MCP endpoint is:

```text
https://archboard-iota.vercel.app/api/mcp
```

It exposes the `generate_architecture_diagram` tool. The tool accepts an Archboard `{ "nodes": [], "edges": [] }` diagram and returns PNG by default. Set `format` to `svg`, `jpg`, or `json` when another format is requested. The endpoint is intentionally unauthenticated for the current deployment.
