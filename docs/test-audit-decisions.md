# Case decisions

Baseline: `6190bd670ec0121063f7f8cd5048121d37f45007`. All 188 registered cases are listed, including the release-tag condition and two opt-in benchmarks. Counts follow Vitest registration: loops inside one case are scenarios, not additional cases. The assistant/policy reviewer also assessed 38 individual scenarios; those normalize to 32 registered cases here.

The Luna 6 medium review used keep/trim/delete with no percentage target. Parent review retained object-identity assertions in layer/icon tests because preserving source objects is an intentional optimization contract; these assertions can fail on cloning. Parent deleted the redundant fixed-point comparison rather than retaining another branching fixture, because the five explicit cases and opt-in benchmark already cover it. Protected good tests are based on the historical evidence in [test-audit.md](test-audit.md), not inferred from lack of failures.

Keep means the named runtime behavior or external/persisted input boundary is distinct; TypeScript does not prove unknown inputs, cancellation, serialization, ownership or integration configuration. Trim retains the stated coverage, sometimes by merging the case. Five cases are deleted outright; three more are merged into survivors, for eight fewer active cases. Both benchmarks remain executable outside default discovery.

## tests/api/mcp-app.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| advertises the app resource on the diagram tool | trim | Keep both UI metadata fields and both read-first entry points; remove duplicate prose fragments. |
| requires the machine-readable schema before diagram generation | trim | Keep schema URI, fallback instruction and validation requirement; remove duplicate prohibitions. |
| exposes the schema as a tool for clients without resource reading | keep · **good test** | Retain the named runtime contract. |
| returns structured metadata alongside the PNG image | keep | Retain the named runtime contract. |
| bundles the bridge-powered download UI without a remote script | trim | Keep download/bridge and remote-script assertions; remove exact marketing copy. |
| lists and reads the MCP Apps HTML resource | keep | Retain the named runtime contract. |

## tests/api/mcp-http-limit.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| caps bytes read from a stream without a declared content length | keep | Retain the named runtime contract. |
| also caps explicitly pre-parsed request bodies | keep | Retain the named runtime contract. |

## tests/api/mcp.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| returns the same inline hosted artifact whether or not a file is requested | keep | Retain the named runtime contract. |
| passes an allowlisted filename and bytes to the local writer | keep | Retain the named runtime contract. |
| does not write invalid local filename folder/requested.svg | keep | Retain the named runtime contract. |
| does not write invalid local filename requested.png | keep | Retain the named runtime contract. |
| does not write invalid local filename aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.svg | keep | Retain the named runtime contract. |
| never writes JSON or validation output | keep | Retain the named runtime contract. |
| generates the legacy skill resource from the executable contract | keep | Retain the named runtime contract. |
| publishes the executable diagram contract | keep | Retain the named runtime contract. |
| rejects malformed diagrams with repairable paths before rendering | keep | Retain the named runtime contract. |
| renders a complete skill-compliant diagram | keep | Retain the named runtime contract. |
| accepts connector typography fields without unsupported-field warnings | keep | Retain the named runtime contract. |
| returns default PNG image content with valid base64 | keep | Retain the named runtime contract. |
| returns downloadable SVG and JSON resources with raster output | keep | Retain the named runtime contract. |
| rasterizes bundled-font text into pixels | keep | Retain the named runtime contract. |
| applies tool defaults at the exported function boundary | keep | Retain the named runtime contract. |
| rejects unsafe image URL javascript:alert(1) before rendering | keep | Retain the named runtime contract. |
| rejects unsafe image URL data:image/svg+xml,<svg/> before rendering | keep | Retain the named runtime contract. |
| rejects unsafe image URL http://cdn.example.com/icon.png before rendering | keep | Retain the named runtime contract. |
| rejects unsafe image URL file:///tmp/icon.png before rendering | keep | Retain the named runtime contract. |
| supports SVG, JSON, and validate output | trim | Keep successful validation report; SVG render and downloadable JSON cases retain the removed smoke calls. |
| returns 413 for a streamed request over one MiB | keep | Retain the named runtime contract. |
| caps the node and edge counts on object and string diagrams | keep | Retain the named runtime contract. |
| caps operations and disallows operations that exceed a diagram limit | keep | Retain the named runtime contract. |
| counts string diagram size in UTF-8 bytes | keep | Retain the named runtime contract. |
| caps png dimensions and area | keep | Retain the named runtime contract. |
| caps jpg dimensions and area | keep | Retain the named runtime contract. |
| caps oversized SVG geometry and rejects unsafe coordinates | keep | Retain the named runtime contract. |
| truncates warnings without allowing strict rendering | keep | Retain the named runtime contract. |

## tests/api/projects.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| rejects an older timestamp without overwriting the saved project | keep | Retain the named runtime contract. |
| accepts a newer snapshot after rejecting a stale one | keep | Retain the named runtime contract. |
| updates a project under the same owner | keep | Retain the named runtime contract. |
| returns not found when another account already owns the ID | keep | Retain the named runtime contract. |
| cannot overwrite a different owner inserted after the ownership lookup | keep | Retain the named runtime contract. |
| returns client errors for malformed project bodies | keep | Retain the named runtime contract. |
| stores, reads and removes a public SVG share | keep | Retain the named runtime contract. |
| round trips presentation settings | keep | Retain the named runtime contract. |
| reuses the profile token until revoked | keep | Retain the named runtime contract. |

## tests/api/skills.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| includes publisher names for public skills and excludes unpublished drafts | keep | Retain the named runtime contract. |
| keeps owned drafts in the authenticated listing without including other owners | keep | Retain the named runtime contract. |

## tests/api/view-archboard-dig.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| accepts a token in the body | keep | Retain the named runtime contract. |
| accepts a token in the query | keep | Retain the named runtime contract. |
| accepts a token in the X-Auth-Token | keep | Retain the named runtime contract. |
| accepts a token in the Bearer | keep | Retain the named runtime contract. |
| accepts nested diagrams and returns the self-contained presentation URL | keep | Retain the named runtime contract. |
| uses the multipart filename as the default project name | keep | Retain the named runtime contract. |
| rejects missing tokens and invalid presentation values | keep | Retain the named runtime contract. |
| rejects oversized bodies and unsupported methods | keep | Retain the named runtime contract. |

## tests/frontend/version.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| uses the beta date and zero-padded sequence format | keep | Retain the named runtime contract. |
| matches the published release tag | keep | Retain the named runtime contract. |
| displays the canonical version on the unauthenticated screen | trim | Keep canonical version display; remove span-wrapper regex. |

## tests/policy/stylesheets.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| allows Tailwind tokens, browser defaults, runtime themes and animations | keep | Retain the named runtime contract. |
| rejects component CSS even inside a base layer or theme variant | keep | Retain the named runtime contract. |
| rejects replacement stylesheets and the deleted legacy path | keep | Retain the named runtime contract. |
| prevents font face exceptions from containing component rules | keep | Retain the named runtime contract. |
| passes on every stylesheet currently in src/ | keep | Retain the named runtime contract. |

## tests/frontend/diagram/eraser.benchmark.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| measures identical bounded eraser sweeps | trim | Exclude from default discovery; preserve ARCHBOARD_BENCHMARK=1 opt-in and fixture. |

## tests/frontend/diagram/eraserBounds.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| does not transform points when the eraser is outside stroke-expanded bounds | keep | Retain the named runtime contract. |
| retains border-width hits outside the node rectangle and rejects more distant swipes | keep | Retain the named runtime contract. |
| matches the previous world-space algorithm for parented, measured strokes and varied swipes | trim | Replace 117 copied-algorithm comparisons with six explicit world-space hit/miss outcomes, including measured endpoint and parent offset. |
| continues to reject empty and missing stroke points | keep | Retain the named runtime contract. |

## tests/frontend/diagram/freehand.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| detects real pen/stylus pressure identically to tldraw | trim | Remove duplicate positive samples; keep mouse default pressure, zero, touch, pen and nondefault mouse branches. |
| matches tldraw stroke options for solid, pen, dashed, and highlighter | keep | Retain the named runtime contract. |
| converts stroke outlines into smooth closed quadratic Bezier paths | keep | Retain the named runtime contract. |
| produces smooth centerline paths for dashed/dotted strokes and dot paths for taps | keep | Retain the named runtime contract. |
| detects fast crossing swipes without tunneling | keep | Retain the named runtime contract. |
| hit tests freehand bounds and exact stroke polyline | keep | Retain the named runtime contract. |
| hit tests freehand nodes in world space including borderWidth margin | keep | Retain the named runtime contract. |

## tests/frontend/lib/googleFonts.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| filters Google Fonts by family name and category | keep | Retain the named runtime contract. |
| bounds visible font results without limiting search matches | keep | Retain the named runtime contract. |
| builds a Google Fonts CSS URL for family previews | keep | Retain the named runtime contract. |
| keeps built-in fonts out of Google stylesheet requests | trim | Merge Arial into loader integration's excluded families; retain deduplication and request-list assertions. |
| requests each remote family once across overlapping preview and selection batches | trim | Retains direct helper's Arial exclusion alongside other built-in families. |

## tests/frontend/features/assistant/assistantModels.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| uses the account model list for both display and submission when the API default is unavailable | keep | Retain the named runtime contract. |
| preserves a saved model when it is available | keep | Retain the named runtime contract. |
| uses the API catalog for API-key authentication | keep | Retain the named runtime contract. |
| reports unavailable models instead of silently sending an unsupported default | keep | Retain the named runtime contract. |
| does not publish a stale model result after its load is interrupted | keep | Retain the named runtime contract. |

## tests/frontend/features/assistant/assistantProviders.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| parses chunked SSE events across boundaries with CRLF line endings | keep | Retain the named runtime contract. |
| converts tool result images into a follow-up user image message | keep | Retain the named runtime contract. |
| streams text, reasoning, tool calls, and usage | keep | Retain the named runtime contract. |
| serializes tool calls and image tool outputs as Responses input items | keep | Retain the named runtime contract. |
| posts to /responses with store:false, stream:true, and parses streamed tool calls and usage | keep | Retain the named runtime contract. |
| groups consecutive user and toolResult messages cleanly | keep | Retain the named runtime contract. |
| streams text, thinking, tool_use, and usage | keep | Retain the named runtime contract. |
| surfaces API error messages cleanly | keep | Retain the named runtime contract. |

## tests/frontend/features/assistant/assistantSkills.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| resolves built-in selections to their public skill versions | keep | Retain the named runtime contract. |
| keeps custom guidance separate from the built-in schema and preserves custom selections | keep | Retain the named runtime contract. |
| falls back safely for invalid stored data null | keep | Retain the named runtime contract. |
| falls back safely for invalid stored data {} | keep | Retain the named runtime contract. |
| falls back safely for invalid stored data {"id":"mine:billing:1","name":"Billing","source":"mine","content":42} | keep | Retain the named runtime contract. |
| falls back safely for invalid stored data {"id":"mine:billing:1","name":"Billing","source":"mine","content":""} | keep | Retain the named runtime contract. |
| reads the selection for each project independently and tolerates blocked or corrupt storage | keep | Retain the named runtime contract. |

## tests/frontend/features/assistant/chatgptAuth.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| rejects an unrelated callback before exchanging its code at http://127.0.0.1:1457/auth/callback?state=expected | keep | Retain the named runtime contract. |
| rejects an unrelated callback before exchanging its code at http://127.0.0.1:1456/auth/callback?state=wrong | keep | Retain the named runtime contract. |

## tests/frontend/features/diagram/compression.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| round-trips Unicode diagram text through deflate | keep | Retain the named runtime contract. |

## tests/frontend/features/diagram/descendants.benchmark.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| measures identical descendant closure fixtures | trim | Exclude from default discovery; preserve ARCHBOARD_BENCHMARK=1 opt-in and fixture. |

## tests/frontend/features/diagram/diagram.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| strips transient fields from nodes and edges without changing the input | keep | Retain the named runtime contract. |
| rejects non-square diamonds | keep | Retain the named runtime contract. |
| rejects a parent that is not a container | keep | Retain the named runtime contract. |
| rejects marker metadata that contradicts a single arrow | keep | Retain the named runtime contract. |
| applies an RFC 6902 replace without changing the input | keep | Retain the named runtime contract. |
| rejects a patch that is not an array of operations | keep | Retain the named runtime contract. |
| rejects a malformed operation | keep | Retain the named runtime contract. |
| rejects a well-formed patch that leaves a dangling edge | keep | Retain the named runtime contract. |

## tests/frontend/features/diagram/editorModel.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| includes nested children when exporting a frame | keep | Retain the named runtime contract. |
| keeps a selected shape isolated from its parent and siblings | keep | Retain the named runtime contract. |
| finds descendants in reverse input order and retains multiple selections | keep | Retain the named runtime contract. |
| terminates for self-links, duplicate IDs and reachable cycles | keep | Retain the named runtime contract. |
| retains unknown selected IDs and includes their children, ignoring empty parent IDs | keep | Retain the named runtime contract. |
| matches the previous fixed-point membership over differently ordered branching hierarchies | delete | Five explicit descendant cases retain transitivity, reverse order, multiple roots, cycles, unknown IDs and isolated selections; opt-in benchmark retains old/new comparison. |

## tests/frontend/features/diagram/huffman.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| round-trips legacy diagram JSON through Huffman compression | keep | Retain the named runtime contract. |

## tests/frontend/features/diagram/lineData.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| preserves zero, false, and empty labels and omits unspecified fields | keep | Retain the named runtime contract. |
| preserves line styles and font settings when converting to connector controls | keep · **good test** | Retain the named runtime contract. |

## tests/frontend/features/diagram/normalization.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| preserves fonts, image metadata, custom fields, and frame relationships | keep | Retain the named runtime contract. |
| retains legacy fallback labels and shape kinds and the original validation messages | keep | Retain the named runtime contract. |
| preserves connector routing, markers, handles, custom metadata, and label fonts | keep | Retain the named runtime contract. |

## tests/frontend/features/editor/diagramLayers.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| keeps reversed root/sibling order and depth-first range-selection order | keep | Retain the named runtime contract. |
| respects collapsed descendants and the collapsed diagram | keep | Retain the named runtime contract. |
| keeps first-id lookup semantics and leaves missing endpoints unresolved | keep | Retain the named runtime contract. |
| keeps empty-parent nodes as roots and handles an empty diagram | keep | Retain the named runtime contract. |

## tests/frontend/features/editor/iconSearch.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| preserves order and the first matching instance across local and remote duplicates | keep | Retain the named runtime contract. |
| filters before deduplicating so excluded duplicates do not hide matching icons | keep | Retain the named runtime contract. |
| matches local names, ids, categories and aliases case insensitively | keep | Retain the named runtime contract. |
| trusts remote query matches while still filtering their category | keep | Retain the named runtime contract. |

## tests/frontend/features/projects/latestProjectSave.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| does not let a stale queued publication abort the keepalive flush | keep · **good test** | Retain the named runtime contract. |
| rechecks the revision after interrupting an upload | keep | Retain the named runtime contract. |
| lets a best-effort keepalive flush finish after the session closes | keep | Retain the named runtime contract. |
| interrupts the active upload before saving only the newest pending snapshot | keep | Retain the named runtime contract. |
| never retries HTTP 400 | keep | Retain the named runtime contract. |
| never retries HTTP 401 | keep | Retain the named runtime contract. |
| never retries HTTP 403 | delete | 400 covers the shared permanent-client-error branch; 401 and conflict-specific 409 remain. |
| never retries HTTP 404 | delete | Same permanent-client-error branch; 400 remains. |
| never retries HTTP 409 | keep | Retain the named runtime contract. |
| never retries HTTP 422 | delete | Same permanent-client-error branch; 400 remains. |
| stops indicating retries when exhausted (keepalive false) | keep · **good test** | Retain the named runtime contract. |
| stops indicating retries when exhausted (keepalive true) | keep · **good test** | Retain the named runtime contract. |
| invalidates a retry when a newer edit cannot be stored | keep · **good test** | Retain the named runtime contract. |
| bounds exponential retries and increases each jittered delay | keep | Retain the named runtime contract. |
| bypasses retry backoff on retryNow | keep | Retain the named runtime contract. |
| retries transient failures with a delayed schedule (network) | keep | Retain the named runtime contract. |
| retries transient failures with a delayed schedule (timeout) | keep | Retain the named runtime contract. |
| retries transient failures with a delayed schedule (429) | keep | Retain the named runtime contract. |
| retries transient failures with a delayed schedule (503) | delete | 503 attempts and delays remain covered by exhaustion and exponential-backoff cases. |
| restarts the newest snapshot immediately when connectivity returns | keep | Retain the named runtime contract. |
| does not let a superseded completion publish saved | keep | Retain the named runtime contract. |
| aborts an active upload and discards pending work on close | keep | Retain the named runtime contract. |
| reports failure and still saves the next snapshot | keep | Retain the named runtime contract. |

## tests/frontend/features/projects/project-api.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| uses confirmed settings after a failed attempt to disable public access | keep | Retain the named runtime contract. |
| never confirms a disable when both the write and readback fail | keep | Retain the named runtime contract. |
| accepts the development server's JSON null for an unlimited project limit | keep | Retain the named runtime contract. |
| rejects malformed project data instead of trusting a generic assertion | keep | Retain the named runtime contract. |

## tests/frontend/features/projects/projectRequest.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| forwards the keepalive option to fetch | trim | Also assert successful request releases its deadline timer. |
| does not start a fetch when the caller is already cancelled | keep | Retain the named runtime contract. |
| stops after the single refresh when the server stays unauthorized | keep | Retain the named runtime contract. |
| refreshes on an unauthorized response even when the error body is not JSON | keep | Retain the named runtime contract. |
| preserves HTTP status when the error response is not JSON | keep | Retain the named runtime contract. |
| bounds token lookup with the same deadline as the request | keep | Retain the named runtime contract. |
| refreshes once on 401 and preserves caller headers | keep | Retain the named runtime contract. |
| recovers a failed initial token lookup with one forced refresh | keep | Retain the named runtime contract. |
| preserves project-limit status and details without retrying mutations | keep | Retain the named runtime contract. |
| rejects malformed success data with a typed boundary error | keep | Retain the named runtime contract. |
| aborts the underlying request at the deadline and clears its timer | keep | Retain the named runtime contract. |
| cancels in-flight fetch when the session ends | keep | Retain the named runtime contract. |
| does not leave a deadline timer after success | trim | Merge zero-timer assertion into successful keepalive forwarding case. |

## tests/frontend/features/projects/projectSaveSchedule.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| uploads on the leading edge, coalesces the burst, and leads again after idle | trim | Also retain isolated-upload no-repeat assertion after the fourth submission. |
| does not repeat an isolated leading-edge upload on the trailing edge | trim | Merge 350 ms no-repeat assertion after the isolated fourth submission in the burst test. |
| flushes the latest pending snapshot with keepalive exactly once | keep | Retain the named runtime contract. |
| publishes pending work immediately on connectivity recovery | keep | Retain the named runtime contract. |
| flushes on hidden and pagehide, retries on online, and removes its listeners | keep | Retain the named runtime contract. |

## tests/frontend/features/projects/projectStorage.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| round-trips fonts and diagram metadata while preserving omitted presentation flags | keep | Retain the named runtime contract. |
| keeps valid workspace membership and discards malformed workspace records | keep | Retain the named runtime contract. |
| restores opaque active snapshots but requires both arrays | keep | Retain the named runtime contract. |
| keeps current extensions and migrates both legacy formats in order | keep · **good test** | Retain the named runtime contract. |
| resolves the same deep link when the scoped Project list arrives | keep | Retain the named runtime contract. |
| isolates undo, redo and editing state on opening another Project | keep · **good test** | Retain the named runtime contract. |
| keeps nested nodes attached in a duplicate | keep · **good test** | Retain the named runtime contract. |
| round trips a changed reference image through active and compressed storage | keep · **good test** | Retain the named runtime contract. |
| rejects a failed write instead of publishing the old active snapshot | keep · **good test** | Retain the named runtime contract. |

## tests/frontend/features/themes/renderedColors.test.ts

| Baseline case | Decision | Change / surviving coverage |
| --- | --- | --- |
| adapts low-contrast solid colors without changing the source string | trim | Remove immutable source-string tautology; retain rendered-color change. |
| adapts gradient stops independently for the current background | trim | Remove immutable source-string tautology; retain gradient and changed/unchanged stop outcomes. |
