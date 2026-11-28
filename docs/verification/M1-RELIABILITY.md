# M1 continuation: approved defaults and availability

Date: 2026-11-28. Follows [the scan slice](M1-SCANS.md), committed as `43ee76d` (`fix(m1): secure scans and establish checks`). M1 remains incomplete.

## Approved decisions

The user approved all recommended answers on 2026-11-28. [The decision log](../../PLAN.md#seven-decision-groups) records browser-only opaque-cookie auth with CSRF, current+previous six-second QR slots and validation-before-Stop acceptance, Asia/Kolkata reports over completed/non-cancelled lectures, present+late as attended, a roster frozen at session start, preserved deleted history, no student live-token retrieval and no initial reopening of completed lectures. Protocol, report/cohort and auth implementations remain separate work; this approval does not claim those features exist.

The same approval selects invite-only teachers, owner-scoped access, same-origin `/api` deployment and replica-set MongoDB. Naman Garg is the project decision owner. Missing facts remain: the real invite issuer, institutional privacy reviewer and student age range, hosting provider/monthly budget/domain, and contributor licence/permission evidence. Synthetic data remains the approved boundary until institutional review; approving a checklist is not evidence of contributor permissions or permission to use real student data.

## Delivered

- `/health/live`: HTTP 200 while the process serves HTTP, independent of the database.
- `/health/ready`: HTTP 200 only while the driver is connected and the application is not draining; otherwise HTTP 503. Health responses are not cached.
- API admission checks run before body parsing/query buffering. A disconnected/draining process returns safe HTTP 503 with `Retry-After: 1`. A healthy process reaches the existing authentication/authorization checks normally.
- Startup awaits a database connection before opening the listener, with five-second connection/server-selection bounds and query buffering disabled. Startup errors expose an error name/code, not raw database URIs, hosts, database names or driver messages. Database helpers propagate failures instead of calling `process.exit` themselves.
- SIGTERM/SIGINT mark the application unready, stop accepting connections, wait for admitted requests, then close MongoDB. Repeated signals do not restart shutdown. A 30-second deadline terminates a stalled process with exit 1; a normal drain exits 0. HTTP header and request-receive timeouts are 15 and 30 seconds; these do not impose full handler execution deadlines.
- Recorded the user's commit policy in root `AGENTS.md`: a descriptive Conventional Commit after each completed milestone/bounded slice, configured Git author preserved, no agent co-author or AI-attribution trailers.

## Verification

Real Node child server processes, disposable MongoDB 8.2.6 replica sets and actual HTTP requests; no production connection or deployment. The original six lifecycle regressions failed against the previous implementation, then passed after the changes.

Backend `npm test`: **40 passed, 0 failed** (33 existing + 7 lifecycle tests). Lifecycle cases cover live without DB; disconnected readiness/API responses; actual connect/disconnect/reconnect; drain admission; failed startup without listening/connection-detail leakage; an in-flight request completing under SIGTERM plus a repeated SIGINT; and a stalled upload terminated at the 30-second drain deadline. The full suite takes approximately 43 seconds because it exercises the real deadline.

Independent review found a test synchronization race in using a separate health round-trip to infer upload admission. Tests now await `100 Continue` before signaling. Installed Node 22 source confirms it synchronously dispatches the request after sending that acknowledgement, so the synchronous application admission gate precedes a later signal callback. The reviewer confirmed the finding resolved and found no runtime regression. `git diff --check` and local documentation-link checks also passed.

Frontend source did not change in this slice. The fresh pre-commit build/type/lint/test checks for `43ee76d` are recorded in [M1-SCANS](M1-SCANS.md). Existing Mongoose duplicate-index and frontend lint/module warnings and dependency advisories remain unresolved.

## Deployment and remaining work

Configure readiness-based traffic admission, process liveness and a deployment termination grace period greater than 30 seconds. Driver readiness changes only when the driver detects disconnect/reconnect; this does not promise instantaneous outage detection or bound every in-flight query. The earlier replica-set Stop preflight still applies.

Next M1 work: enforce the approved student-token denial, implement the approved HMAC/grace/lifecycle contract with key-ID/storage/rotation procedures, preserve terminal Stop evidence beyond QR payload TTL, and add browser scan/display smoke coverage. Shared rate limiting and handler deadlines remain open. After the necessary cohort/lifecycle foundation, implement M2 reports under Q4 and then the deterministic planner. No additional approval of Q1/Q2/Q4 is needed.
