# Student marking and retired QR transport contracts

Date: 2026-12-01. Bounded ADR-003/Phase 8 slice from `c278753`. Full Phase 8 remains partial. Synthetic accounts and owned MongoDB 8.2.6 memory replica sets only; no real student data, deployment or publication.

The raw-response observations below describe that historical contract-only slice. The subsequent [typed mark projection](MARK-PROJECTION.md) removes private fields from the mark wire response; it retains stored evidence and public correction state.

## Scope and retained behavior

| Method | Path | Operation ID |
| --- | --- | --- |
| POST | `/api/attendance/mark` | `markAttendance` |
| GET | `/api/attendance/qr/{sessionId}` | `getRetiredStudentQR` |

Coverage reaches **27 operations over 24 paths**. Parsed deep comparison preserves all **25 prior operations, 22 paths and 136 prior components**. Existing YAML blocks were not reserialized; inserted blocks disable duplicate-object aliases. Seven explicit schemas are new. Generated declarations, existing mark Axios request/result types, canonical aliases and a compile fixture accompany the source. The client keeps its string argument, optional cancellation and 10-second timeout. The retired operation is deprecated and has no web wrapper or success response. No API controller/model/middleware/security/policy, dependency or lockfile changes.

Mark success returns the existing raw **own Attendance record**, including IP, user agent, QR metadata, revision and correction actor when present. `AttendanceMarkRecord` describes that JSON separately from history/correction projections, with closed known fields and optional/null historical evidence. It does not export a Mongoose model type or introduce a serializer. This existing response/document coupling and private-evidence exposure to the authenticated owner remain limitations; this slice does not claim a sanitized response.

Unsafe Origin/fetch-site/CSRF checks run before body parsing/authentication. The string `qrData` contains a JSON QR object; unknown body/payload keys are ignored. The route's validator.js `isLength` checks 10–4096 after subtracting surrogate pairs **and variation-selector presentation sequences** from JavaScript UTF-16 length. The parser separately caps **4096 UTF-16 code units**. OpenAPI describes these authoritative checks without inaccurate JSON Schema code-point length bounds. Parser rules retain UUID/session and ObjectId syntax, protocol-specific token/field checks and safe nonnegative timestamp/slot checks; no new coercion or trimming rule is introduced. JSON and URL-encoded requests remain supported.

After parsing, lecture existence and eligibility precede existing own student/lecture natural-key recovery. A frozen roster supplies eligibility when present; otherwise current class/section applies. Recovery returns the **current corrected status, including absent**, before signature/liveness checks, even after expiry, Stop or session cleanup. A parseable invalid signature can recover an eligible existing record; it cannot create a new one. Fresh scans still require valid live protocol evidence; server acceptance timing, stale-validation rejection, unique-index arbitration and the admitted-before-Stop policy remain unchanged.

Retired retrieval accepts **any nonempty route segment** without UUID validation, session lookup or mutation. Authenticated students always receive 403, including guessed, foreign and expired sessions; wrong role receives 403 and missing authentication 401. Safe GET needs no CSRF header. It shares read admission 180/account/minute; marking uses scan admission 30/account/minute. Both retain shared privacy/request-ID headers, early CORS exceptions, parser limits, quota/draining/session-authority envelopes and retry/cookie semantics. Controller mark fallback 500 has no body requestId; unexpected global errors do. Not every shared failure is independently injected for both operations in the new tests; existing focused/runtime suites retain the broader policy coverage.

## Builder evidence

The valid initial real HTTP RED failed **2/2** solely on missing operation validators: actual mark 200 and retired retrieval 403. Immediate GREEN passed **2/2**. Expanded new HTTP characterization passed **10/10**. Final serial focused checks passed **39/39** in **21.266 seconds**: 10 new HTTP, 3 metadata, 12 unchanged attendance and 14 unchanged signed-QR lifecycle checks, including admitted-before-Stop coverage.

New HTTP checks cover actual signed/legacy inserts, concurrent natural-key recovery, actual teacher correction to absent followed by invalid-signature recovery after Stop/cleanup, manual rows, omitted/null historical evidence, frozen/current eligibility, authenticated-key isolation, ignored fields, URL-encoded input, supplementary/variation-selector/parser boundaries, anonymous valid-CSRF 401, CSRF/parser/CORS/role failures, arbitrary retired segments without mutation, quotas, draining, actual authority failpoint and actual insert failure. Metadata and compile fixtures protect the distinct raw response and generated request/result aliases.

```sh
node --test --test-concurrency=1 apps/api/tests/mark-contract.test.js apps/api/tests/mark-contract-metadata.test.js apps/api/tests/attendance.test.js apps/api/tests/qr-lifecycle.test.js
npm run contract:generate
npm run contract:check
npm run typecheck
git diff --check
```

Generation, contract/schema drift, root API/web typecheck (including the new compile fixture), parsed prior-value preservation and diff whitespace checking passed. Private ephemeral logs are under mode-0700 `/tmp/sih-mark-contract-builder-20261201`, files mode 0600: `red.log`, `green.log`, `expanded.log`, `focused.log`, `generate.log`, `check.log`, `types.log` and `preserved.log`. The first draft run had a helper-shape error; the recorded valid RED followed its correction. A later expanded-test syntax error was corrected before the passing expanded/final runs. Neither is counted as feature-missing RED evidence. Fixtures close their owned server/connection/replica and restore their own failpoints; no broad process or directory cleanup was performed.

## Independent verification

An independent verifier ran the following checks strictly serially on the frozen working tree based on `c27875362cd81613c50b4348a27f8ad245b1187f`. Every command exited 0. No implementation changes or dependency fixes were made during verification.

| Command | Fresh result | Wall time |
| --- | --- | --- |
| `npm test` | API **324/324** (311 prior + 13 new), web **14/14**; zero failed, cancelled or skipped | 61.008 s |
| `npm run contract:check` | Schema validation and generated declaration drift passed | 1.953 s |
| `npm run typecheck` | API planner boundary and complete web compile fixtures passed | 2.936 s |
| `npm run lint` | Zero-warning ESLint passed | 2.612 s |
| `API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu npm run build` | Fresh production build passed | 15.723 s |
| `API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu PLAYWRIGHT_SERVER_MODE=production npm run test:browser` | **84/84** existing production Chromium checks; no failures or retries | 51.884 s |
| `npm audit --prefix apps/api --audit-level=high` | **0 vulnerabilities** | 0.651 s |
| `npm audit --prefix apps/web --audit-level=high` | **0 vulnerabilities** | 0.655 s |

The test-runner durations within the root unit command were 58.922 seconds for API and 1.264 seconds for web. Playwright reported 51.0 seconds internally. Browser checks used synthetic intercepted fixtures plus the existing actual Next → Express → disposable MongoDB cookie lifecycle fixture; no application database or real student data was used. No new load or recovery run was warranted for this contract/type-only slice.

A fresh temporary generation used `apps/api/node_modules/.bin/openapi-typescript docs/api/openapi.yaml -o /tmp/sih-mark-contract-independent-20261201/regenerated-api.d.ts` (0.652 s), then `node /tmp/sih-mark-contract-independent-20261201/preserved.cjs` (0.326 s) asserted byte-for-byte declaration equality and parsed deep equality for **all 25 prior operations, 22 prior paths and 136 prior components**. The resulting contract contains **27 operations over 24 paths**. API runtime source, both dependency manifests and both lockfiles have no changes against the base commit. Both independent code-quality and anti-pattern reviews reported no actionable findings.

All **193 tracked or untracked non-prose source/configuration files** were SHA-256 frozen before checks and matched afterward, including the OpenAPI YAML, generated declaration, source aliases and new tests/compile fixture. Only Markdown prose was excluded. The identical before/after manifest SHA-256 is `4d5592b1a733d2329cea3c0f3063a708fbd608c8f61dbede7052118100c52a8b`.

Private evidence is in mode-0700 `/tmp/sih-mark-contract-independent-20261201`, with mode-0600 files: `unit`, `contract`, `types`, `lint`, `build`, `browser`, `audit-api`, `audit-web`, `generation` and `preserved` each have `.log` output and `.json` command/exit/duration/process records. `source-before.json`, `source-after.json` and `final-integrity-cleanup.json` record the freeze and cleanup proof; baseline/final listener snapshots and the baseline process/directory snapshots remain private there. No unexpected verification errors occurred. These local logs are ephemeral and are not committed.

The verifier sampled only descendants of its launched commands, recording 230 observed process IDs/arguments and 26 newly observed Mongo temporary directories. After completion, no matching owned processes or new Mongo directories remained; fixture listeners **3100/3101** were absent. All **11 preexisting `/tmp/mongo-mem*` directories** and unrelated listeners **5173/8000/55432** were retained. Harness teardown completed cleanup; no process kills or directory deletions were needed. Final `git diff --check` passed.

## Remaining work

Hosted CI evidence remains pending until the slice is pushed. Broader backend JavaScript-to-TypeScript conversion/service extraction, raw own-mark response/document coupling and private-evidence exposure to its authenticated owner, full Phase 8, sustained/final-topology capacity and recovery, manual accessibility/camera/device checks and institutional privacy/data/deployment approvals remain open. Local proof and clear reviews do not establish release acceptance. This slice authorizes no migration or deployment.
