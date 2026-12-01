# Public transport types

`src/api.d.ts` is generated from [`docs/api/openapi.yaml`](../../docs/api/openapi.yaml)
with the API's exact development dependency `openapi-typescript`. It currently covers
`GET /api/attendance/planner` and the eight existing authentication/browser-session
operations (`csrf`, registration, login, profile, logout, logout-all, session list
and session revoke), teacher QR start, refresh, status and Stop, plus six lecture
create/list/detail/update/delete operations and four attendance report GET operations
(student history, teacher-scoped student history, owner roster and teacher aggregate).
Attendance marking, retired QR retrieval, correction and audit operations remain outside
this partial contract. MongoDB documents are not transport types.

From the repository root:

```sh
npm run contract:generate
npm run contract:check
```

Edit the OpenAPI source, regenerate and commit both files together. Never hand-edit
the declaration file or add competing planner/auth/session/teacher-QR/lecture/report DTOs. `contract:check` compiles the
canonical JSON Schemas and every operation/request/response reference with
development-only Ajv, then uses the generator's native
`--check` to reject drift without rewriting the artifact. Backend CI runs it after
`npm ci`.

The existing `apps/api/scripts/planner-contract.js` development-only module exposes
operation response/request validators while preserving its `plannerResponses`
compatibility export. It is not imported by the running API. Real HTTP contract
checks use synthetic MongoDB fixtures; [auth verification](../../docs/verification/AUTH-CONTRACTS.md)
, [teacher QR verification](../../docs/verification/QR-CONTRACTS.md) and
[lecture verification](../../docs/verification/LECTURE-CONTRACTS.md) and
[report verification](../../docs/verification/REPORT-CONTRACTS.md) record scope
and limitations.

Consumers use type-only relative imports of `components`/`operations`; Node strips
them and Next compiles them away. This folder has no runtime code, package install,
workspace registration or framework dependency. API installation remains separate
from web installation. Production installs do not need generation tools.

The report slice passed independent API 294/294, web units 14/14, contract/schema drift, root API/web typecheck and zero-warning lint, with both reviews clear after the historical null-status correction. A fresh production build, all 83/83 production Chromium checks and final source-integrity/resource cleanup checks passed; see [report verification](../../docs/verification/REPORT-CONTRACTS.md). Full Phase 8 remains open.
