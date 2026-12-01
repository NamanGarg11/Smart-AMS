# Public transport types

`src/api.d.ts` is generated from [`docs/api/openapi.yaml`](../../docs/api/openapi.yaml)
with the API's exact development dependency `openapi-typescript`. It currently covers
`GET /api/attendance/planner` and the eight existing authentication/browser-session
operations (`csrf`, registration, login, profile, logout, logout-all, session list
and session revoke), teacher QR start, refresh, status and Stop, plus six lecture
create/list/detail/update/delete operations and four attendance report GET operations
(student history, teacher-scoped student history, owner roster and teacher aggregate), plus owner correction and audit operations, student marking and retired student QR retrieval
(**27 operations over 24 paths**). Marking has a distinct explicit public projection excluding device/QR evidence, internal
validation timing, correction actor and document version. A native typed serializer derives its
output from the generated schema; public correction state and historical timestamps remain
([verification](../../docs/verification/MARK-PROJECTION.md)). MongoDB model types are not exported as transport types.

From the repository root:

```sh
npm run contract:generate
npm run contract:check
```

Edit the OpenAPI source, regenerate and commit both files together. Never hand-edit
the declaration file or add competing planner/auth/session/teacher-QR/lecture/report/correction/audit/marking DTOs. `contract:check` compiles the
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
[report verification](../../docs/verification/REPORT-CONTRACTS.md) and
[correction/audit verification](../../docs/verification/CORRECTION-CONTRACTS.md) record scope
and limitations. [Marking/retired QR verification](../../docs/verification/MARK-CONTRACTS.md)
records the historical contract-only slice. Independent API 324/324, web 14/14, contract/type/strict-lint checks, a fresh production build, production Chromium 84/84, zero-vulnerability audits and frozen-source/resource cleanup passed; both reviews are clear. Hosted CI and full Phase 8 remain open.

Consumers use type-only relative imports of `components`/`operations`; Node strips
them and Next compiles them away. This folder has no runtime code, package install,
workspace registration or framework dependency. API installation remains separate
from web installation. Production installs do not need generation tools.

The report slice passed independent API 294/294, web units 14/14, contract/schema drift, root API/web typecheck and zero-warning lint, with both reviews clear after the historical null-status correction. A fresh production build, all 83/83 production Chromium checks and final source-integrity/resource cleanup checks passed; see [report verification](../../docs/verification/REPORT-CONTRACTS.md). Full Phase 8 remains open.

The correction/audit slice adds two operations, reaching 25 operations over 22 paths while preserving every prior path/component. Focused HTTP/metadata/existing overrides passed 29/29; generation, contract drift and root API/web typecheck passed. Both independent reviews found no blocking issues; optional test-teardown hardening was subsequently completed in the [ID-normalization follow-up](../../docs/verification/CORRECTION-ID-NORMALIZATION.md). Independent full API 310/310 and web units 14/14 passed. Independent contract/schema drift, root API/web typecheck, strict lint and a fresh configured-origin production build passed. All **84/84 production Chromium checks** passed, including the new historical audit-date regression, with no retries or failures. Final frozen-source integrity, zero-vulnerability API/web audits and owned-resource cleanup checks passed. The generated audit type includes authorized reason/request/actor fields and optional/null historical timestamps; the UI renders omitted timestamps as Not recorded. Full Phase 8 remains open.
