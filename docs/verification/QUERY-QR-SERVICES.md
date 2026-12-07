# QR, report and audit query services

Date: 2026-12-07. Bounded Phase 8 modularity slice; this is not a claim that Phase 8 or the roadmap is complete.

`qrService.js` owns session lookup, lecture ownership, retained evidence fallback, refresh, Stop and status composition. It reuses the existing QR display/rotation and transactional lifecycle utilities. Missing session/lecture checks precede ownership; ownership precedes live rendering or mutation. Status continues to expire live rows through transactional Stop, retain the original timing projection, and count persisted attendance for that lecture/session.

`attendanceReportService.js` owns student target resolution, owner roster projection, teacher report orchestration, trusted planner history and owner audit queries. Existing aggregation helpers, typed planner arithmetic, filters, scope, ObjectId/date values, pagination, stable sorting, deleted history and legacy coverage remain in use. Planner advice still includes unfiltered historical gaps even with a subject filter. Audit reads retain their existing entries and pagination projection, including reads for deleted lectures.

Controllers retain HTTP response envelopes, no-store behavior, logging and transaction error mapping. The attendance mark and correction write handler bodies are unchanged. No model, shared utility, contract, dependency or frontend changes are part of this slice.

The read handlers now deliberately narrow the expected error boundary: only service ownership failures and genuine report/planner input parser failures receive domain HTTP statuses. An unexpected storage error carrying a `status` or private `message` receives the operation's generic 500 response. This is intentional hardening of the former arbitrary `error.status` handling, not an exact-preservation claim for unexpected errors. Correction write error handling is unchanged.

## Verification

All fixtures are synthetic and use an owned MongoDB 8.2.6 replica set. The direct service suite starts no HTTP server. Existing wire suites and the focused error-boundary suite use loopback HTTP. Sandbox-denied fixture attempts were rerun with approved local fixture access.

| Check | Result | Local evidence |
| --- | --- | --- |
| Before extraction: `node --test --test-concurrency=1 tests/qr-contract.test.js tests/qr-lifecycle.test.js tests/reports.test.js tests/report-contract.test.js tests/overrides.test.js` | 74 passed, 0 failed; exit 0 | `/tmp/sih-query-qr-baseline-20261207.log` |
| New direct service tests before services existed | 0 passed, 8 failed with missing service modules; exit 1 | `/tmp/sih-query-qr-red-20261207.log` |
| Direct service tests after extraction | 8 passed, 0 failed; exit 0 | `/tmp/sih-query-qr-green-20261207.log` |
| Extraction regression: `node --test --test-concurrency=1 tests/query-qr-services.test.js tests/qr-contract.test.js tests/qr-lifecycle.test.js tests/reports.test.js tests/report-contract.test.js tests/overrides.test.js tests/correction-contract.test.js tests/planner-contract.test.js` | 105 passed, 0 failed; exit 0 | `/tmp/sih-query-qr-regression-20261207.log` |
| New unexpected-error checks with the former read `error.status` branches temporarily restored | 1 passed, 4 failed; exit 1. Student/teacher/planner exposed the supplied status; audit exposed status/message. Existing roster generic handling passed. | `/tmp/sih-query-errors-red-20261207.log` |
| Final `node --test --test-concurrency=1 tests/query-service-errors.test.js tests/query-qr-services.test.js` | 13 passed, 0 failed; exit 0 | `/tmp/sih-query-errors-green-20261207.log` |
| Changed controller whitespace checks and comparison of attendance mark/correction write handler bodies with HEAD | Passed | `git diff --check` and exact function-body comparisons |

Direct checks cover authorization before live QR access, server attendance counts, timing, expiry, token-free retained evidence, idempotent Stop, rollback when evidence persistence fails, full owner-scope pagination with literal expected totals, deleted history and ObjectId sort order, frozen/legacy roster projections, planner history gaps, and audit ownership/filter ordering. Five HTTP checks inject controlled storage failures into the real query paths to verify generic failures without private database messages.

## Remaining work

This slice does not migrate JavaScript services to TypeScript or complete the broader Phase 8 roadmap. Operational deployment evidence and production data approvals remain outside these synthetic local checks. Full repository verification and the bounded slice commit are handled by the coordinating implementation stream.
