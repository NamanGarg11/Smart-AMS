# Attendance marking service extraction

Date: 2026-12-07. Bounded ADR-002/Phase 8 slice from `92c723b`. Full Phase 8 remains partial. Synthetic fixtures and owned disposable MongoDB only; no live database, deployment or migration.

`apps/api/src/services/attendanceService.js` now owns the existing non-HTTP marking flow through `recordAttendance({ student, qrData, ipAddress, userAgent })`. It returns `{ attendance, lecture, alreadyMarked }` without Express request/response objects. `apps/api/src/controllers/attendanceController.js` translates HTTP input/output and retains the typed `serializeAttendanceMark` public allowlist. `apps/api/tests/attendance-service.test.js` adds eight direct service checks without importing the app or starting an HTTP server. These are the only three application/test files changed.

The extracted sequence preserves student-role and QR-format rejection before database access, lecture lookup and current/frozen eligibility before recovery, own-record lookup before signature/liveness validation, the existing two-second revalidation rule, one attendance insertion with the same private metadata, and exact duplicate-key arbitration followed by winner lookup. Corrections survive replay after Stop and QR payload cleanup. An unrelated duplicate or a missing winner still propagates as an error.

Expected service failures use the existing status-error pattern plus the local `ATTENDANCE_REJECTED` code. Only that code maps its status/message in the controller; arbitrary database/runtime errors carrying a `status` still take the existing generic 500 path. `QR_VALIDATION_STALE` retains its existing 400 message. Mongoose hooks and the ambient request-budget context remain in use.

No wire contract, response message/projection, model, dependency, QR/authentication policy, query/write policy or endpoint changed. The service remains JavaScript; this slice adds no repository abstraction, dependency injection framework or new TypeScript checking boundary.

## Builder evidence

This is a characterization-first refactor, not a newly invented failing behavior. The pre-edit suite passed against the frozen baseline before extraction began.

| Check | Result | Duration |
| --- | --- | --- |
| Pre-edit marking/projection/contract/lifecycle characterization | 40/40 passed | 22.277 s |
| New direct service checks | 8/8 passed | 2.099 s |
| Post-extraction combined selection | 48/48 passed; no failures/cancellations/skips | 23.233 s |

From `apps/api`, the combined command was:

```sh
node --test --test-concurrency=1 tests/attendance-service.test.js tests/attendance.test.js tests/attendance-mark.test.js tests/mark-contract.test.js tests/mark-contract-metadata.test.js tests/qr-lifecycle.test.js
```

Direct checks cover disconnected early rejection, missing lecture/cohort/frozen eligibility, signed acceptance with one business write and retained device/QR/timing evidence, corrected replay, invalid signature, concurrent calls and an unrelated unique-index error. Existing HTTP checks retain public projection, real duplicate-key winner and error-redaction coverage. The disposable replica set is pinned to MongoDB 8.2.6 with the existing `/tmp/sih-mongodb-binaries` cache. `git diff --check` passed.

Private builder logs: `/tmp/sih-service-baseline-20261207.log`, `/tmp/sih-attendance-service-focused-20261207.log` and `/tmp/sih-attendance-service-regression-20261207.log`.

## Independent verification

Independent verification used Node **22.23.5**, npm **12.2.3** and frozen application/test source. All commands exited 0. Independent quality review found no blocking issues.

| Root command | Result | Wall time |
| --- | --- | --- |
| `npm test` | API **333/333**, web **14/14** passed | 61.046 s |
| `npm run contract:check` | Schema/declaration drift passed | 1.641 s |
| `npm run typecheck` | Existing API/web boundaries passed | 2.642 s |
| `npm run lint` | Strict zero-warning lint passed | 2.355 s |
| `API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu npm run build` | Fresh production build passed | 16.286 s |
| `API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu PLAYWRIGHT_SERVER_MODE=production npm run test:browser` | **84/84** production Chromium checks; no failures or retries | 51.639 s |

Existing web-unit `MODULE_TYPELESS_PACKAGE_JSON` and browser `NO_COLOR`/`FORCE_COLOR` notices were informational; no check failed. No audit or performance rerun was needed for this extraction.

Private ephemeral logs, command/result records and before/after inventories are in `/tmp/sih-attendance-service-verify-20261207-stqxem3g`; they are not committed. Final source hashes matched the freeze, including unchanged canonical/generated contracts. Owned verification resources were cleaned up, no new relevant processes remained, and ports 3100/3101 were free. Unrelated processes were preserved.

## Remaining work

Hosted CI remains pending until push. Broader backend TypeScript conversion and service extraction, full Phase 8, institutional privacy/data/deployment approvals and sustained/final-topology capacity acceptance remain open. These local checks do not establish capacity or release readiness.
