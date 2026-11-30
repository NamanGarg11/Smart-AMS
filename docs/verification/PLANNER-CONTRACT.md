# Public planner contract

Date: 2026-11-30. Bounded Phase 8 / [ADR-003](../adr/003-types-and-contracts.md) slice. Only `GET /api/attendance/planner` is covered; the full API contract, other typed services and complete Phase 8 remain open.

## Ownership and unchanged behavior

[`docs/api/openapi.yaml`](../api/openapi.yaml) is the canonical public planner wire contract. `openapi-typescript` **7.13.0**, an exact API development dependency, generates [`packages/contracts/src/api.d.ts`](../../packages/contracts/src/api.d.ts). The API planner aliases the generated forecast/status types; its existing compile-only fixture continues to enforce `forecastOnly: true`, nullable numbers/scenario, known status values and unknown raw inputs. The browser planner and its intercepted browser fixtures use generated types. Axios `getPlanner` uses the generated query and success-envelope types. Other API calls retain their existing `QueryParams` contract.

No endpoint, controller, query implementation, session policy or arithmetic changed. The API lockfile adds 30 development dependency entries; no existing dependency version changed. Imports of generated declarations are type-only and erase under native Node and Next. The contracts folder has no runtime package, framework, workspace install or MongoDB types. The separate application lockfiles/setup remain intact. Ajv **8.20.0** and YAML **2.9.1** are exact development dependencies used only by tooling/tests; production requests do not load them.

The spec records target/scenario string syntax and numeric bounds, accepted leading zeros, omitted scenario nulls, all five statuses, aggregate coverage and assumptions. `subject` is case-insensitive literal contains; the server preserves query whitespace (the UI trims it). The server's 100 UTF-16-code-unit subject limit can reject non-BMP strings sooner than JSON Schema's 100-code-point `maxLength`; this discrepancy is explicit in the parameter description. Unsupported query keys remain ignored, including identity/count, report pagination and date-filter keys. Repeated consumed keys remain invalid.

Production `__Host-session` and development `attendance_session` cookie alternatives reflect environment configuration, not simultaneous credential choices. The endpoint is student-only and this GET needs no CSRF token. Normal API responses have `no-store`, `noindex, nofollow` and generated `X-Request-ID`; disallowed-Origin CORS rejection happens before the first two headers. Response schemas preserve the actual 400/401/403/429/503/504/500 bodies and conditional body request IDs. Global parser 400/413 responses for supplied GET bodies are documented too. Retry-After is mandatory for 429, present for readiness/counter 503, absent for session-authority 503. Optional headers use inline Header Objects because the pinned generator emits referenced response headers as required.

## Commands and guard checks

From the repository root:

```sh
npm run contract:generate
npm run contract:check
node --test --test-concurrency=1 apps/api/tests/planner-contract.test.js apps/api/tests/planner.test.js apps/api/tests/reports.test.js apps/api/tests/overrides.test.js
npm audit --audit-level=high --prefix apps/api
npm run typecheck
npm run lint
npm test
API_PROXY_TARGET=http://127.0.0.1:3101 npm run build
PLAYWRIGHT_SERVER_MODE=production npm run test:browser -- --workers=1
```

Backend CI runs `contract:check` immediately after `npm ci`. It first validates canonical JSON Schemas and compiles response references with Ajv, then invokes the generator's native `--check`. It does not regenerate tracked output during checking.

Before type integration, a deliberately stale declaration in an owned temporary directory caused native `--check` to exit **1** and remained unchanged. A temporary missing schema reference caused generation to exit **1**. An invalid JSON Schema `type` was initially accepted by the generator (exit **0**), motivating the small Ajv check rather than assuming generation validated every schema constraint. The same invalid-type probe then exited **1** through the Ajv check. All temporary probe directories were removed; no negative artifact remains.

## Observed local verification

- Final independent clean API `npm ci` installed **215 packages**; the API dependency audit found **zero vulnerabilities**. The lockfile adds 30 development entries without changing existing dependency versions.
- Root `contract:check`, strict API/web type checking, zero-warning web lint and the production Next build all passed. Stale declaration, missing-reference and invalid-schema probes failed as intended without rewriting canonical source.
- The full API suite passed **190/190**, including ten real HTTP planner contract checks; web unit tests passed **13/13**. Earlier focused policy/wire/report/override checks passed **46/46** against disposable MongoDB with synthetic fixtures. Contract checks validate actual JSON bodies for all five forecast states, query failures, missing/non-student/CORS credentials, quota/readiness/counter errors and planner-storage/budget failures. They check privacy/retry/request-ID headers and reject missing literal markers, invented statuses and accidental private fields.
- The first whitespace query fixture failed because Mongoose trims stored subject strings. The corrected fixture uses a trimmed stored subject and verifies an untrimmed spaced query matches zero lectures, preserving actual server behavior.
- The complete production Chromium suite passed **79/79 in 49.6 seconds**, serially with one worker. API suites and Next builds did not run concurrently with it. The earlier focused default-development planner checks passed **2/2 in 9.8 seconds**.
- An owned temporary production-only install omitted `openapi-typescript`, Ajv, YAML and TypeScript. Native imports of the planner and attendance controller, plus production Express app composition, passed with MongoDB disconnected; the forecast returned the expected `below_target` result. The temporary install was removed.
- The final verification inventory contained **210 unchanged source files**, including the generated declaration. Build/type/browser artifacts stayed ignored. Browser teardown left no verification server/database/test processes or listeners on ports **3100/3101**. Two independent source reviews reported no actionable findings before documentation reconciliation.

Final independent logs were recorded locally under `/tmp/sih-contract-final-{api-ci,api-audit,contract-check,tests,typecheck,lint,build,browser,production-smoke,source-cleanup}.log`; these ephemeral logs are not committed. The wire suite does not exercise supplied GET body parser errors, every session-authority failure or the global unexpected-500 branch; their schemas were checked against middleware source. No live database, deployment, environment changes or real student records were used.

## Primary references and limits

The [official generator introduction](https://openapi-ts.dev/introduction) documents OpenAPI 3.0/3.1 support, type-only output and import usage. Its [CLI reference](https://openapi-ts.dev/cli) documents output and native `--check`; the [official release](https://github.com/openapi-ts/openapi-typescript/releases/tag/openapi-typescript%407.13.0) identifies the pinned version. The [pinned generator response transform](https://github.com/openapi-ts/openapi-typescript/blob/openapi-typescript%407.13.0/packages/openapi-typescript/src/transform/response-object.ts) explains referenced-header requiredness; the [OpenAPI 3.1 Header Object](https://spec.openapis.org/oas/v3.1.0.html#header-object) follows Parameter Object fields. [Ajv's JSON Schema reference](https://ajv.js.org/json-schema.html) documents its 2020-12 class and schema validation.

The schema describes public transport, not database identity, verified scheduling, institutional attendance policy or full API coverage. JSON Schema validates shape; existing policy/report assertions validate arithmetic and authorization semantics. Future auth/lecture/report/QR contracts should expand this single canonical source in bounded slices. Hosted CI, full auth/lecture/report/QR contracts, broader typed services, manual accessibility/device acceptance, capacity, deployment topology, institutional/privacy and milestone acceptance gates remain open.
