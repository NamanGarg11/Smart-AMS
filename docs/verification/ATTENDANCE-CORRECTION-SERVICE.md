# Attendance correction service extraction

Date: 2026-12-07. Bounded ADR-002/Phase 8 slice from `525836d`. Full Phase 8 remains partial. Synthetic fixtures and owned disposable MongoDB only; no live database, deployment or migration.

`apps/api/src/services/attendanceCorrectionService.js` owns the existing correction flow through `correctAttendance({ actorId, lectureId, studentId, submittedBody, requestId })`. The authenticated actor ID, target IDs, submitted body and request ID are plain inputs. It returns `{ id, status, source, revision, lastCorrectedAt }` without Express request/response objects. `apps/api/src/controllers/overrideController.js` delegates the write and retains HTTP adaptation. `apps/api/tests/attendance-correction-service.test.js` adds nine direct behavior checks without importing the app or starting an HTTP server. These are the only three application/test files changed.

Body validation still runs before database access: only status, reason and expectedRevision are accepted, with the same values/bounds and trimmed reason. The transaction preserves lookup/order and predicates: lecture lookup, owner check, nondeleted active/completed frozen roster, frozen membership, canonical roster student ID, existing attendance lookup and exact reviewed revision. A missing legacy revision still means zero. The lecture attendanceRevision guard continues to serialize corrections with deletion/lifecycle changes.

The existing bounded `runTransaction` orchestrator and session propagation remain unchanged. The attendance update/create and appended audit retain the same fields, before/after snapshots, reason, request ID and timestamps. Corrections preserve original QR/device/timing evidence, source and marking time. Failed audit insertion rolls back both attendance and the lecture guard. Concurrent first marks or corrections yield one winner and one audit.

The controller retains success status/projection, Cache-Control, `sendTransactionFailure`, exact natural-key duplicate mapping, existing arbitrary `error.status` handling and error logging. Service errors propagate to that adapter. The audit GET handler is unchanged. No wire contract, model, dependency, authentication/feature flag, QR policy or endpoint changed. The service remains JavaScript; no repository abstraction, dependency injection framework or TypeScript checking boundary was added.

## Builder evidence

The unchanged correction/transaction suites characterized baseline `525836d` before extraction.

| Check | Result | Duration |
| --- | --- | --- |
| Pre-edit overrides/correction contract/metadata/transactions | 36/36 passed | 18.565 s |
| Direct correction service checks | 9/9 passed | 1.558 s |
| Post-extraction combined selection | 45/45 passed; no failures/cancellations/skips | 20.317 s |

From `apps/api`, the combined command was:

```sh
node --test --test-concurrency=1 tests/attendance-correction-service.test.js tests/overrides.test.js tests/correction-contract.test.js tests/correction-contract-metadata.test.js tests/transactions.test.js
```

Direct checks cover disconnected malformed input; missing lecture, foreign owner and frozen membership; lifecycle rejection; current cohort movement; manual projection/audit; mixed-case canonical student identity and exact revisions; legacy zero/private evidence; real MongoDB audit-validation rollback for new/existing rows; concurrency for new/existing rows; and original casting/unrelated duplicate errors. The disposable replica set is pinned to MongoDB 8.2.6 with the existing `/tmp/sih-mongodb-binaries` cache. `git diff --check` passed.

Private builder logs: `/tmp/sih-correction-service-baseline-20261207.log`, `/tmp/sih-correction-service-direct-20261207.log` and `/tmp/sih-correction-service-regression-20261207.log`.

## Fresh verification

Independent quality review found no issues and confirmed the extracted transaction, validation, HTTP error handling and audit read handler match the baseline after argument substitution. The parent coordinated and observed the following fresh checks against frozen application/test source using Node 22.23.5 and npm 12.2.3. All commands exited 0.

| Root command | Result |
| --- | --- |
| `npm test` | API **342/342**, web **14/14** passed; no failures, cancellations or skips |
| `npm run contract:check` | Schema/declaration drift passed |
| `npm run typecheck` | Existing API/web boundaries passed |
| `npm run lint` | Strict zero-warning lint passed |
| `npm run build` | Fresh configured-origin production build passed |
| `npm run test:browser` | **84/84** production Chromium checks passed in 51.4 s |

Build/browser commands used `API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu`; browser execution also used `PLAYWRIGHT_SERVER_MODE=production`. Existing module-format and color-environment notices were informational. No dependency audit or capacity rerun was needed for this extraction.

Parent-observed hash comparison against the verification snapshot showed unchanged application/test source and canonical/generated contracts; only the four existing documentation files changed, alongside this new evidence file. `git diff --check` passed. Private ephemeral logs are `/tmp/sih-correction-service-{full,contract,types,lint,build,browser}-20261207.log`.

## Remaining work

Hosted CI remains pending until push. Broader backend TypeScript conversion and service extraction, full Phase 8, institutional privacy/data/deployment approvals and sustained/final-topology capacity acceptance remain open. These focused local checks do not establish capacity or release readiness.
