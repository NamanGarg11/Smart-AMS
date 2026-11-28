# M1 continuation: authoritative scans and deployment preflight

Date: 2026-11-28. Follows [M1-INITIAL](M1-INITIAL.md). This records an independent implementation slice; M1, production readiness and the 1,000-user target remain incomplete.

## Delivered

- Reconciled [roadmap task status](../../PLAN.md#first-10-tasks) with the existing implementation. Kept original test evidence and unvalidated estimates intact.
- Replaced the mark endpoint's Attendance insert, session-array append and lecture-counter increment with one Attendance insert. Kept the existing student/lecture unique index; added no new unique index. Stored server `acceptedAt`, `source: QR_SCAN` and `qrProtocol: legacy-uuid-v1` without backfilling historical rows.
- Bounded and parsed QR input before querying. The submitted lecture must match the stored session for new attendance. Current cohort checks apply to both new scans and existing-record disclosure. Queries use the authenticated student ID.
- Return HTTP 200 with top-level `alreadyMarked: true` and the current own attendance on retry, including after token expiry, Stop or QR-session TTL cleanup. Concurrent student/lecture duplicate-key conflicts return the same record; other database errors remain errors. Teacher corrections are never overwritten. A new success returns `alreadyMarked: false`; the existing `data.attendance`/`data.lecture` shape remains compatible.
- Lecture list/detail/update DTOs derive `presentStudents` from Attendance rows with status `present`. QR status derives `scannedCount` from Attendance for that lecture/session, regardless of later status corrections. Retained stored counters/arrays are no longer authoritative. No report-denominator or late-attendance policy has been selected by this change.
- Retained UUID token rotation, exact current-token matching and the six-second token-age check. Validation no longer changes an expired session as a side effect. HMAC, grace, strict Stop ordering, lifecycle races and session-start transactions remain open.
- Completed the unfinished app factory and wired the real server to it, with all existing route mounts and database connection awaited before listening. Added exact env CORS origins and bounded proxy trust, safe blocked-preflight responses and local-development defaults. Production requires explicit CORS configuration. This does not finish readiness/drain/deadline/rate-limiter work.
- Implemented the read-only native-driver data audit and an `audit:data` command. Added CI checks and a MongoDB binary cache for the disposable test replica sets.

## Verification

Node 22.23.5, npm 12.2.2; disposable MongoDB 8.2.6 replica sets. Local listeners/child processes and npm advisory requests required execution outside the restricted sandbox. No application or production database was contacted by tests or audit work.

| Check | Observed result |
| --- | --- |
| New scan regressions against old code | 2 passed, 8 failed, including concurrent retry, expired replay, count derivation, session binding and operator-shaped payloads. |
| Existing unfinished HTTP/audit tests against stubs | 4 passed, 8 failed. Origin/proxy checks and audit findings reproduced missing behavior. |
| Backend `npm test` | 33 passed, 0 failed: 10 scan tests, 9 HTTP/proxy tests, 3 audit tests, 11 original security tests. Scan and security fixtures now use the production app factory. |
| Normal scan command monitoring | Exactly one `insert` into `attendances`; no `update`, `findAndModify` or `delete`. |
| Concurrent scan fixture | 12 simultaneous requests: one new success, 11 existing-record successes, one durable row and the same returned row ID. This is a correctness fixture, not capacity evidence. |
| Retry/correction fixture | Existing corrected row returned after expiry/Stop and after session deletion; current cohort enforced, authenticated student scope preserved. |
| Audit fixture | Clean and deliberately dirty datasets checked; duplicates, expiry, orphan references and legacy counter drift counted; actual index/topology inspected. Command monitoring confirms no writes/index mutations, and output excludes fixture IDs and private values. |
| Frontend `npm run typecheck` / `npm test` | Exit 0; 2 tests passed. No frontend page changes in this continuation. |
| Frontend `npm run lint` | Exit 0; 0 errors, 25 existing warnings. |
| Document/config checks | 65 local links/anchors checked, no broken targets; CI YAML parsed successfully; `git diff --check` passed. |
| Independent implementation review | No actionable findings in the scoped scan/retry, CORS/proxy, audit and CI changes. Reviewer did not rerun tests; test results above were run by the implementing agent. |

Existing duplicate Mongoose index warnings and the frontend TypeScript test module-type warning remain. Frontend production build evidence is from the [initial tranche](M1-INITIAL.md#verification); it was not rerun for this backend-only continuation. CI configuration was added locally and has not been executed on GitHub. Critical browser/camera coverage is still thin; add Playwright scan/QR-display smoke tests before changing those pages in the later frontend phase.

## Read-only data audit and deployment

Pre-commit recheck (2026-11-28): backend 33/33 and frontend 2/2 tests passed; frontend typecheck, lint (25 existing warnings) and the full production build passed. This fresh build supersedes the earlier build-recheck limitation above.

From `smart-attendance-backend`, run `npm run audit:data` with the intended `MONGODB_URI` already selected (or in local `.env`). Prefer a read-only database identity. Do not paste connection strings into tickets or logs. The script loads no application models, performs no repair/index creation, and emits only counts, index presence and topology capability. Errors omit raw driver messages and connection strings.

The audit reports duplicate student/lecture attendance groups and extra rows, duplicate **live** QR sessions per lecture, expired sessions still flagged active, orphan attendance lecture/student references, orphan QR lecture references and legacy present-counter mismatches. It also verifies an actual unconditional, non-sparse unique student/lecture index and whether the connected topology supports transactions. Expired active rows must also be reviewed before any partial `isActive` unique index, even though they are not included in the live-conflict count.

Exit codes: 0 = no findings and both prerequisites present; 2 = findings, missing unique index or unsupported transaction topology; 1 = incomplete/failed audit. After the single-insert cutover, stored counter mismatches are expected historical diagnostics: read DTOs use Attendance, so review them separately rather than restoring per-scan counter writes. The audit's independent queries are not a point-in-time snapshot; use a quiet/write-paused migration window and repeat before applying any unique-index migration. Resolve duplicate/orphan findings with a reviewed migration and preserved history, never automatic deletion or `syncIndexes()`.

Before deploying, confirm `topology.supportsTransactions: true` and `indexes.attendanceStudentLectureUnique: true`, then rehearse Stop/rollback using synthetic data on the selected deployment topology and database identity. The audit checks capability, not transaction permissions or a complete deployment test. No live database audit or index migration was run here. The scan concurrency guarantee depends on that existing unique index actually being present.

**Stop rollback:** a standalone database cannot execute the existing transaction. Provision a replica set before release. If the deployment is incompatible, pause scan/Stop traffic and roll back the release under that pause; do not bypass the transaction or re-enable independent writes. Reconcile accepted Attendance rows and session/lecture terminal state before resuming. Back up before any later data repair; this continuation performs no destructive schema migration.

The CI workflow caches `/tmp/sih-mongodb-binaries` with MongoDB 8.2.6, Ubuntu 24.04 and runner architecture in the key. First/cold runs still download it. Action usage follows the official [checkout](https://github.com/actions/checkout), [setup-node](https://github.com/actions/setup-node) and [cache](https://github.com/actions/cache) documentation.

## Dependency audit

Both `npm audit --json` commands completed against npm's advisory service; each returned exit 1 for vulnerabilities. Sandbox DNS failures were retried outside the sandbox and are not counted as successful audit evidence. Counts describe the lockfiles on this date, including transitive and development dependencies; severity is the registry's classification, not an exploitability assessment.

| Lockfile | Total | Critical | High | Moderate | Low |
| --- | ---: | ---: | ---: | ---: | ---: |
| Backend | 13 | 2 | 8 | 3 | 0 |
| Frontend | 19 | 3 | 13 | 3 | 0 |

Backend critical packages: `mongoose`, transitive `proxy-addr`. Frontend critical packages: `next`, `swiper`, transitive `tar`. The audit advertises fixes, including Next 15.5.29, but no dependency upgrades or automatic `npm audit fix` were applied in this correctness slice. Remediation and fresh full checks remain release work. Rerun the audits when preparing the dependency patch; registry results can change.

## Remaining decisions

Q1 client type, Q2 QR/Stop rules and Q4 denominator/timezone/cohort rules remain unanswered. Q4 gates the M2 reports slice and its deterministic planner dependency. No default has been silently adopted. ADR-012's real institutional reviewer has been requested and remains unassigned; synthetic data only until the required owner/approvals are recorded. QR signing-key ID, rotation/storage procedures must be documented before HMAC implementation. See [the roadmap](../../PLAN.md) for the remaining milestone and release gates.
