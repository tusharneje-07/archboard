# Coding Standards

## UI

Controls come from `src/components/ui`, and those exports own their look. Pick a `variant` or
`size`; do not restyle one with `className`. If none fits and the look is a generic concept, add a
variant to the component; a look that belongs to one feature stays in that feature's own component,
not in `src/components/ui`. Layout classes (width, flex, margin, position) belong on the parent.

Don't style a raw `<button>`, `<input>`, `<select>`, or `<textarea>` to look like a control a
primitive provides. Raw elements are right when the element isn't that control: semantic rows, tabs,
resize handles, swatches, editor surfaces, anything whose behavior or geometry differs by design.

### Style

Style with Tailwind classes in the component that renders the element.

- Component styles belong in Tailwind utilities, including styles for generated descendants.
- `src/styles/tailwind.css` contains Tailwind imports and theme tokens, runtime theme variables,
  animation keyframes, and browser defaults. It must not contain component selectors.
- The only other stylesheet is `src/styles/fonts.css` for font faces.
  `pnpm check` enforces these boundaries and rejects new stylesheets.
- No `style={{ ... }}` or inline `<style>` for static values a class covers. Values computed at
  runtime are fine.
- Theme-only rules use `@variant dark` and `@variant light`, not `.dark` selectors.
- Arbitrary values like `[margin:-5px_0_0]` are fine for one-off values. A color, spacing, or font size
  that repeats belongs in the Tailwind theme (`src/styles/tailwind.css`).

### Composition

Compose or extend a component instead of copying its markup and classes. When a call site repeats a
treatment another one already uses, make it a variant or a slot on the shared component.

## Effect

Effect v4 (`effect`) is the standard for work that can fail: saves, sync, retries, auth, network calls, and
assistant sessions. Apply it to new and changed code. Existing code migrates when you touch it. See
[ADR 0001](docs/adr/0001-effect-v4-for-failure-prone-work.md).

Pure work stays plain TypeScript: diagram geometry, compression, image encoding, and synchronous UI state.

- Import from `effect`. Use `Schema` for validation, not `zod`.
- Write effects with `Effect.gen` and `yield*`. Use `pipe` only for single operators such as
  `Effect.withSpan` or `Effect.retry`.
- Model each failure as a `Data.TaggedError` class. Inside Effect code, never throw or reject with a bare
  `new Error(...)`.
- Wrap each promise-based call with `Effect.tryPromise` or `Effect.try`.
- Give every I/O effect `Effect.withSpan` with a dotted name, such as `project.request`.
- Retry with a `Schedule`, not a hand-written loop.
- Call `Effect.runPromise` or `Effect.runFork` only at the edges: React hooks, event handlers, and server
  entry points. Never call them inside Effect code.
- In new or changed code that does I/O, don't use `async`/`await` or bare Promise chains. Use `await`
  only where a library needs a Promise at the edge.

No lint rule enforces these yet. Review checks them.

## Domain terms

Use the names in [GLOSSARY.md](GLOSSARY.md) for code, types, and UI copy. Don't use the words listed under
_Avoid_.

## Checks

Dependency installation sets up Vite+ Git hooks. Before each commit, `vp staged` runs
`vp check --fix` on staged files to fix formatting and lint issues, and blocks remaining errors.
Run `pnpm exec vp hooks enable` to enable hooks in an existing clone.

Run `pnpm verify` before you call work done. Use focused checks during editing, and reuse a passing result for the same unchanged tree; rerun after changes, failures, or unresolved concerns. It runs:

- `pnpm check`: `vp check` (lint, format, and type checking, with the Cloudflare oxlint preset, Tailwind class rules,
  Archboard policy rules, and no `any` or non-null `!`).
- `pnpm test` (including stylesheet ownership policy tests) and `pnpm build`.

`pnpm typecheck` remains available for a standalone TypeScript project-reference check; it is not an additional required verification pass.

## Handlers in large components

V8 gives every closure created in one render a single shared scope. A memoized handler keeps the
scope of the render that created it, and that scope holds the other memoized values of that render.
When handlers in one component change at different times, each keeps an older scope that holds older
handlers, and old renders, with their server config and thread data, stay in memory for as long as
the component is mounted. React Compiler's memoized closures do the same.

## React Compiler

The compiler memoizes a component or hook only when it can prove the code follows React's rules.
Anything it can't prove, such as reading a ref during render or calling `setState` from an effect,
makes it skip the whole function without a build error. Lint reports each skip as a `react(...)`
warning with the note "React Compiler skipped optimizing this component or hook".
