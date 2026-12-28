# CI failure audit, 2026-11-28 to 2026-12-28

Audit window: 2026-11-28 through 2026-12-28 UTC (GitHub `created=2026-11-28..2026-12-28`). Requested source revision: `6190bd670ec0121063f7f8cd5048121d37f45007`; checkout HEAD matched. Repositories: `tusharneje-07/archboard` and `RazoBeckett/archboard`.

## Method and denominator

Read `AGENTS.md`, `/home/razobeckett/.config/opencode/AGENTS.md`, `CODING_STANDARDS.md`, and `docs/compute-workflows.md`. Used `gh api --paginate` on each repository's Actions runs endpoint, then fetched each failed run's jobs and logs with `gh api` / `gh run view --log-failed`. Run PR associations in Actions metadata were often empty; PR numbers below are mapped by matching the failed commit/branch to the repository's all-state PR listing. Push and pull-request events for the same commit are counted as separate workflow runs.

| Repository | All runs | Failed | Successful | Other conclusions |
| --- | ---: | ---: | ---: | ---: |
| upstream `tusharneje-07/archboard` | 230 | 32 | 198 | 0 |
| fork `RazoBeckett/archboard` | 93 | 15 | 78 | 0 |
| Total | 323 | 47 | 276 | 0 |

All 47 failed run job records and logs were retrievable. No unavailable log was observed. The 47 runs reduce to fewer distinct commit-level failures because workflows ran on both push and PR events. All causes below are deterministic based on the logged command/error; none is classified flaky. Evidence is based on logged failure output, not merely the failed conclusion.

PR-only runs: upstream 17 failures and 70 successes (87 total); fork 3 failures and 21 successes (24 total). Upstream PR failure rate: 19.5%. Confirmed flaky-test failures: 0/87. Among upstream PR failures, seven are deterministic setup/configuration failures, two are obsolete assistant-skill expectations, one caught the font regression below, and seven are formatting/lint/type defects. Configuration failures and stale assertions are avoidable friction, but are not intermittent flakes. No transient infrastructure failure was established.

## Failure classification

### Upstream: `tusharneje-07/archboard` (32/230)

| Class | Failed run IDs | Evidence and follow-up |
| --- | --- | --- |
| Setup/configuration: pnpm install policy | `52147026732`, `52146950065`, `50651140186`, `50593176257`, `50592267906`, `50590361165`, `50589933809` | `52147026732` / `52146950065` fail install with `ERR_PNPM_NO_AGENT_SKILLS_DIR`; PR #55 is the relevant branch family. The five effect-sync runs fail install with `ERR_PNPM_IGNORED_BUILDS`, naming ignored dependency build scripts. These are reproducible install-policy/configuration failures, not product failures or flaky installs. |
| Lint/type defect | `52069224171`, `51995976383` | PR #46 (`refactor/slim-assistant-client`). `vp check` reports two `typescript(TS2591)` errors in `tests/frontend/version.test.ts` lines 13–14: `process` is not found when reading `GITHUB_REF_TYPE` / `GITHUB_REF_NAME`. Both commits fail consistently; no successful retry for either SHA appears in the run history. |
| Test failure; likely stale test expectation | `51573667342`, `51573655483`, `51573273631`, `51573243726` | PR #35 skills branch. `tests/frontend/features/assistant/assistantSkills.test.ts` → “migrates old built-in selections to the current generated contract without fetching the removed file” fails on `expect(migrated).toBe(systemAssistantSkill)`: received the current `href: "/skills/archboard-diagram-0.2v.md"`, expected object has no `href`. The two commits each fail on both push/PR runs. Log does not establish a production bug; this is an identity/deep-shape expectation mismatch. No successful same-SHA retry observed. |
| Formatting defect | `50837984103`, `50837973376`, `50831361219`, `50831348608`, `50825770019`, `50825756795`, `50736652106`, `50736630562` | PR #29 lightweight-code-editor branch. `vp check` says “Formatting issues found” (the 2026-12-21 05:37 log specifies five files for run `50736630562`). Each commit's push/PR run repeats the deterministic formatter failure. These are formatting defects, not flakes. |
| Mixed: real font regression and stale field expectation | `50248470457`, `50248450623` | PR #24 line-label appearance. `tests/frontend/features/diagram/lineData.test.ts`, tests “preserves zero, false, and empty labels and omits unspecified fields” and “preserves line styles and font settings when converting to connector controls”. The first expected `radius: 0`, got `lineLabelRadius: 0`; the second expected DM Mono / 18, got Google Sans / 10. Both push and PR events fail on the same commit. Follow-up commit `c18da3e360b72afe65fa011d366faa2c089307b3` restores `data.fontFamily`, `data.fontSize`, and `data.fontWeight` fallbacks in `lineConnectorData`; merged in `acb64ee` (#24). The existing font test caught a real product regression and is a **good test**. The radius field assertion was separately stale and was corrected to `lineLabelRadius`. |
| Lint defect | `49974094730`, `49973991501`, `49973982287` | PR #21 mobile/workspace branch plus main push. `vp check` reports three errors among lint diagnostics, including Tailwind `no-unknown-classes` for feature-specific classes such as `assistant-error`, `assistant-attachment-error`, `profile-token-error`, `font-picker-error`, and `export-preview-failed`. Deterministic code/style violations. |
| Lint defect | `48019636811` | Main push, 2026-12-08. `vp check` reports five lint errors, including `noConsole` diagnostics (e.g. `scripts/mcp-local.ts`, `src/app/main.tsx`, `vite.config.ts`) and excessive cognitive complexity. Deterministic. |
| Lint defect | `47687755401`, `47686964214` | Main pushes, 2026-12-06. Both report two lint errors; logs name excessive cognitive complexity and `noConsole` violations in API/application files. Deterministic. |
| Setup/configuration: test environment | `47389867034`, `47389838993`, `47389791538` | Main and PR #3 production-quality branch, 2026-12-04. `vite.config.ts` fails to load with `Production mode: PROD_TEST_WORKOS_CLIENT_ID is required.` This is missing test environment configuration in the invocation, not a product test catch or transient infrastructure. |

### Fork: `RazoBeckett/archboard` (15/93)

| Class | Failed run IDs | Evidence and follow-up |
| --- | --- | --- |
| Lint/type defect | `52069216950`, `51995960053` | Same slim-assistant commits as upstream #46; `TS2591` on `process` in `tests/frontend/version.test.ts` lines 13–14. Both fail deterministically. |
| Setup/configuration: pnpm install policy | `50651138352`, `50593171759`, `50592261743`, `50590357410`, `50589866807` | Same effect-project-sync commits as upstream #26. Install logs show `ERR_PNPM_IGNORED_BUILDS`. Repeated on five commits; deterministic policy/configuration issue. |
| Formatting defect | `48478195381`, `48478189396`, `48477586448`, `48477558022` | Two sync/upstream commit pairs. `oxfmt --check` reports format issues in one file on each commit. Deterministic. |
| Lint defect | `48478646729` | Main push, 2026-12-10. `npm run verify` reports three lint errors and 170 warnings; diagnostics include Tailwind `no-unknown-classes`. Deterministic. |
| Lint/type defect | `47761664752`, `47761647447` | OXC migration branch pair, 2026-12-07. PR run reports `src/features/editor/Editor.tsx:556:3: This value cannot be modified`; push run reports one lint error. Same commit; deterministic. |
| Lint defect | `47752477229` | Main push, 2026-12-07. `npm run verify` reports two errors and 169 warnings, including `noConsole` and cognitive-complexity diagnostics. Deterministic. |

## Test quality judgment

The line-label font mapping test is a substantiated **good test**: the CI log showed DM Mono/18 becoming Google Sans/10; the directly inspected follow-up application fix restored those fallbacks. The same commit corrected obsolete radius/patch field expectations. Do not classify every failure in one test file alike.

The assistant-skill identity failure was a stale expectation about a generated/versioned skill. The obsolete test explicitly mentioned a removed file; it had already been replaced before this audit's baseline. The current version-resolution and custom-guidance tests protect active behavior.

The version test's TypeScript errors are test environment/type maintenance, not executed assertions. No failed run was demonstrated to pass unchanged on retry, so there is no evidence of a flaky test in the window. A deterministic failure can still be low-value maintenance; those categories stay separate.

## Retry / later-fix evidence and limitations

All 47 failed logs were retrieved. Repeated push/PR failures for one SHA have the same signature and are duplicate events, not independent bugs. A directly verified product fix on a later SHA establishes the font regression; a passing unchanged retry would be needed to establish intermittent behavior. Some historical PR associations were recovered from branch/commit matching because Actions metadata had empty PR arrays. This audit covers Actions CI; external Vercel authorization/deployment checks are separate and are not part of the test-flake denominator. No production or preview deployment settings were changed.

The local agent-history audit and protected regression cases are recorded in [test-audit.md](test-audit.md). “No observed flakes” does not prove zero flake probability.

## Key Actions references

- [Upstream run 51573667342](https://github.com/tusharneje-07/archboard/actions/runs/51573667342) — assistant skill assertion.
- [Upstream run 50248470457](https://github.com/tusharneje-07/archboard/actions/runs/50248470457) — line-data assertions.
- [Upstream run 52069224171](https://github.com/tusharneje-07/archboard/actions/runs/52069224171) — TypeScript errors.
- [Upstream run 50651140186](https://github.com/tusharneje-07/archboard/actions/runs/50651140186) — pnpm ignored build scripts.
- [Fork run 47761664752](https://github.com/RazoBeckett/archboard/actions/runs/47761664752) — OXC lint error.
