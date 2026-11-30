# Smart Attendance

Next.js frontend and Express/Mongoose backend. Start with [PLAN.md](PLAN.md) for milestones and open decisions, [the ADR index](docs/adr/README.md) for architecture, and [execution details](docs/EXECUTION.md) for remaining work.

Application code lives in `apps/api` and `apps/web`, following the CPMS Platform `apps/` convention. See [the repository structure](docs/STRUCTURE.md) for folder responsibilities, command shortcuts and deployment path changes.

## Setup

New QR sessions require the separate signing-key configuration in [QR-KEYS](docs/QR-KEYS.md). Replace the `.env.example` placeholder with a locally generated key or an injected hosting secret. Production startup rejects missing/invalid QR keys.

The initial checks used Node 22.23.5 and npm 12.2.2. Each application keeps its own lockfile. From the repository root, install both with:

```sh
npm run setup
```

Alternatively, install them separately from the root with `npm ci --prefix apps/api` and `npm ci --prefix apps/web`.

The API requires Node 22.18.0 or later in the 22.x line, or Node >=24.0.0, for default native TypeScript stripping; CI remains pinned to Node 22.23.5. The planner runs directly from `.ts` source without a loader or build. Type checking is a separate development/CI step; production installs may omit dev dependencies. See [typed planner verification](docs/verification/TYPED-PLANNER.md) for the bounded conversion and runtime constraints.

Copy each application's `.env.example` to `.env` or `.env.local` as appropriate and replace placeholders locally. Never commit real credentials. The application database must be a MongoDB replica set: stopping a QR session updates the session and lecture transactionally. A standalone MongoDB server does not support that operation. A managed replica-set connection can be used instead of the local example.

Run `npm run dev` in each application directory. The frontend defaults to 3000; the API defaults to 5000. The browser calls same-origin `/api`; frontend `API_PROXY_TARGET` forwards to the backend (local default `http://127.0.0.1:5000`). Backend `APP_ORIGIN` must match the actual frontend URL. Production requires one exact HTTPS APP_ORIGIN and derives CORS from it; an explicit production CORS_ORIGINS must contain only that same origin. Local development can use explicit local origins; paths, wildcards and credentials are rejected. See [AUTH-CUTOVER.md](docs/AUTH-CUTOVER.md) before deployment. Old JWT/localStorage sessions are retired and require re-login.

`TRUST_PROXY` defaults to empty (forwarded client IPs ignored). Behind a reverse proxy, list only its actual IPs/CIDRs or a suitable Express subnet name such as `loopback`. The proxy must overwrite untrusted forwarding headers; verify the full ingress path before IP-based rate limiting. Boolean trust, numeric hop counts and all-address CIDRs are rejected. Do not copy a proxy subnet from another deployment.

## Checks

Report APIs use completed lectures with frozen eligible rosters; present + late count as attended. Legacy/orphan records remain visible with coverage warnings; unknown teacher denominators return null. See [the report contract and verification](docs/verification/M2-REPORTS.md). `npm run audit:boundaries` in the backend produces read-only aggregate review counts without changing attendance. The student dashboard now includes the deterministic “Can I skip?” planner; report pages show coverage warnings and history pagination. [Planner/UI verification](docs/verification/AI1-PLANNER.md) records the remaining limits.

The [teacher attendance CSV export](docs/verification/M2-CSV.md) quotes embedded data, uses IST timestamps and prefixes formula-like values for spreadsheet viewing. Those protective tabs remain in programmatic imports; the download includes all statuses regardless of the on-screen filter.

[Teacher dashboard/list verification](docs/verification/M2-TEACHER-READS.md) covers full-scope totals, live QR counts, weighted completed-roster attendance, bounded Date/Status sorting and pagination, unknown-roster warnings and real session links. [Global attendance sorting](docs/verification/M2-ATTENDANCE-SORT.md) adds highest-first rounded roster percentages before pagination, with unknown rosters last. The teacher collection endpoint accepts only documented scalar filters. Full milestones and release gates remain open.

[Lecture creation/registration verification](docs/verification/FORMS-ACCESSIBILITY.md) covers associated labels/headings, field bounds, India-day defaults, persistent error/busy feedback, guarded submissions and cancellation on leaving lecture creation. Notifications share the existing Sonner renderer. Independent local verification passed 13 web unit tests and 70 production Chromium checks; the final strengthened form selection passed 6/6 with fresh type/lint. The [teacher attendance recovery slice](docs/verification/TEACHER-ATTENDANCE-RECOVERY.md) adds persistent read/retry feedback, retained rosters and correction reasons, cancellable stale reads, IST display and table/print basics. Independent local checks passed 13 web unit tests, typecheck, strict lint, a production build and all 79 production Chromium checks. Full Phase 8/M1/M2, manual accessibility, capacity and typed-service acceptance remain open.

[Public home/about verification](docs/verification/PUBLIC-PAGES.md) records truthful server-rendered attendance copy, mobile navigation, visible FAQ/schema, optional validated `SITE_ORIGIN`, public-only discovery and private noindex/no-store. Production regression checks passed with both unset and synthetic configured origins. The [public social preview](docs/verification/PUBLIC-SOCIAL-PREVIEW.md) adds a fixed 1200 × 630 PNG at `/social-preview`; home/about advertise its absolute URL only when a validated `SITE_ORIGIN` is set for both build and server. Without it, image metadata is omitted. The card uses Next's bundled font without external assets. A real publication domain, measured lab/field Web Vitals and broader accessibility/device review remain open; no site was deployed.

[Student schedule/dashboard verification](docs/verification/M2-STUDENT-READS.md) covers Asia/Kolkata date boundaries, Today/All dates filters, bounded server pagination, full preview counts and explicit read failures. Student access continues to use frozen membership or an actual current cohort; the schedule endpoint excludes deleted lectures while attendance reports preserve retained history.

The private [API client budget](docs/verification/M1-CLIENT-DEADLINES.md) includes CSRF preparation and HTTP dispatch, capped at ten seconds. Timeout/cancellation does not automatically replay a mutation or prove the server rolled it back. Server response and transaction budgets are described below; selected-topology timing and wider release checks remain open.

The [database stage limits](docs/verification/M1-DATABASE-BOUNDS.md) cap connection-pool waits at one second and socket inactivity at five seconds. Supported Mongoose queries/aggregations and application transaction commit commands have a three-second server execution cap; selection/connect limits remain five seconds. These are separate stage limits, not an end-to-end request or transaction deadline. A timed-out write can still have committed: review its result before an explicit retry. Do not add deprecated `timeoutMS` or `timeoutMode` settings to `MONGODB_URI`; startup rejects them. Broader anonymous/edge protection and capacity verification remain open.

Application transactions now use [bounded retry orchestration](docs/verification/M1-TRANSACTION-BUDGETS.md): up to three callback attempts and two commit calls, with an eight-second monotonic budget checked before new work and before commit. An uncertain commit is never resolved by replaying the callback. The request guard described below adds HTTP lifetime checks; neither mechanism can interrupt an operation already in flight.

Authenticated requests now have [shared per-account admission limits](docs/verification/M1-REQUEST-LIMITS.md), backed by MongoDB rather than a process-local counter or shared campus-IP quota. Each fixed minute allows 30 scan attempts, 60 QR polling/refresh requests, 180 other reads and 60 other writes; Stop uses the write quota, independently of polling. Sign-out and own-session revocation remain available after quota exhaustion. A denied request returns 429/`Retry-After`; counter-storage failure returns 503 without clearing the session. Apply the reviewed explicit migration for the new request-counter TTL index before rollout. The [CSRF bootstrap follow-up](docs/verification/M1-BOOTSTRAP-LIMITS.md) adds shared admission of 2000 new anonymous allocations per client IP per fixed minute and 60 bootstrap reads per existing context per fixed minute, while authenticated API quotas stay per account. Fixed-window bursts, multiple contexts/IPs, edge protection and capacity validation remain open.

The [API response budget](docs/verification/M1-REQUEST-BUDGET.md) defaults to eight seconds, including CSRF checks and body parsing. `API_REQUEST_TIMEOUT_MS` may shorten it to an integer between 100 and 8000 milliseconds. Expiry returns safe 504 guidance and closes that HTTP connection; a disconnected/expired request cannot start subsequent guarded model operations or transaction attempts/commits. A command already dispatched may still commit, and a busy/suspended event loop can delay timers. Check current state before explicitly retrying a timed-out mutation.

[Request error reporting](docs/verification/M1-ERROR-REDACTION.md) uses fixed event labels, generated request IDs and numeric driver codes rather than raw exception messages/objects. Unexpected lecture failures return generic messages; the `X-Request-ID` response header identifies the corresponding log entry. External ingress/provider logging still needs deployment review.

[API request validation](docs/verification/M1-VALIDATION.md) enforces lecture field allowlists, scalar identity inputs, strict identifiers/calendar dates/times and valid merged timing updates. JSON and URL-encoded bodies are capped at 64 KiB; oversized requests return 413. The subsequent [atomic lecture identity slice](docs/verification/ATOMIC-LECTURES.md) enforces duplicate uniqueness through a full database index after the required write-paused audit/backfill/index migration; its day preserves the existing fixed UTC+05:30 interpretation. The migration remains unapplied to a real database.

From `apps/api`:

```sh
npm test
npm run typecheck
```

`npm test` starts a disposable MongoDB 8.2.6 replica set and loopback HTTP server using synthetic fixtures. It does not connect to the application's configured database. The first run downloads a platform binary to `/tmp/sih-mongodb-binaries`; it needs download access, compatible MongoDB system libraries, and permission to start local processes/listeners. Later runs reuse that binary. The [CI workflow](.github/workflows/checks.yml) caches it by MongoDB version, runner architecture and Ubuntu version, alongside npm lockfile caches. Local verification evidence is below.

The canonical [partial OpenAPI contract](docs/api/openapi.yaml) covers `GET /api/attendance/planner`, the eight existing authentication/browser-session operations and four teacher QR lifecycle operations (start, refresh, status and Stop). Run root `npm run contract:generate` after a schema edit and `npm run contract:check` to validate JSON Schemas and detect generated-type drift. The planner policy/UI, authentication/session and teacher QR Axios consumers use [generated type-only transport declarations](packages/contracts/README.md). Historical verification of the earlier planner contract slice passed API 190/web 13 tests, contract/type/lint/build checks, production-only native imports/app composition and all 79 production Chromium checks; clean API install/audit found zero vulnerabilities. See [planner contract verification](docs/verification/PLANNER-CONTRACT.md) for scope, commands and limits. The [auth contract verification](docs/verification/AUTH-CONTRACTS.md) records the subsequent bounded auth slice. The [teacher QR contract verification](docs/verification/QR-CONTRACTS.md) records the current bounded slice: independent API 257/257, web 14/14, contract/type/strict-lint checks, a fresh production build, all 80 production Chromium checks and two clear reviews. Remaining lecture/report/override/scanner contracts and Phase 8 acceptance remain open.

API type checking currently covers only the typed planner policy, its generated transport type dependency and its compile-only contract fixture. Root `npm run typecheck` runs this check, then the frontend check. The remaining JavaScript API modules are outside that static-checking boundary.

From `apps/web`:

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

The unit suite covers error-message handling and stale-session response isolation. For Chromium UI smoke checks, install its browser with `npx playwright install chromium`, then run `npm run test:browser`. Most browser checks use synthetic intercepted API fixtures. One additional check runs actual Next → Express → disposable MongoDB cookie login/reload/revocation. The browser harness requires backend dependencies too, owns ports 3100/3101, caches a temporary MongoDB binary, and never reads the application database URI or real student data. Camera hardware and production HTTPS remain separate checks. Production builds enforce TypeScript and ESLint checks. `npm run lint` now enforces zero warnings; [cleanup verification](docs/verification/M1-LINT-CLEANUP.md) supersedes the historical warning totals in the [initial M1 record](docs/verification/M1-INITIAL.md). Public pages use a system font stack; the build no longer fetches Google font assets. See [public-page verification and production browser mode](docs/verification/PUBLIC-PAGES.md).

[QR display reliability checks](docs/verification/M1-QR-DISPLAY.md) cover expiry preservation, inactive reloads, serialized refreshes, stale-image hiding and retryable failures. [Scanner checks](docs/verification/M1-SCANNER.md) cover shared camera/manual submission, denied-camera recovery, delayed decoder results and navigation cancellation. Synthetic camera tests download and checksum the decoder's pinned WASM binary on the first run and reuse a temporary cache; CI caches it too. Physical-camera and wider mobile/accessibility checks remain open.

These checks do not establish support for 1,000 users, full feature parity, live-data readiness, or publication rights. Those gates remain in the roadmap.

## Database preflight and rollback

Index creation is now explicit: pause writes, run backend `npm run migrate:indexes` for a read-only preview, resolve findings, then use `npm run migrate:indexes -- --apply` for the reviewed index changes. This includes existing account uniqueness as well as attendance/session invariants. Do not start a fresh application database without this migration. Run `npm run reconcile:sessions` in bounded batches for expiry recovery before auditing stale active sessions. See [the QR implementation evidence](docs/verification/M1-QR.md) for migration order and remaining limitations. No live migration has been performed.

The [atomic lecture identity slice](docs/verification/ATOMIC-LECTURES.md) adds a full unique index over teacher, trimmed case-sensitive lecture number/class/section and the stored date's India day. Before rollout, keep all writers paused, run the read-only audit/migration preview, resolve duplicate/invalid identity findings, then explicitly apply the bounded canonical-day backfill and index migration. Require `indexes.lectureIdentityUnique=true` and a clean follow-up audit before resuming writers. Deleted lectures retain their reservation. No real-data migration or deployment has been performed.

From the backend directory, run `npm run audit:data` against an explicitly chosen `MONGODB_URI` using a read-only database identity (or the local `.env`). It prints aggregate counts and capability booleans, never row IDs, names, emails, tokens or the URI. It uses the native driver without loading models or creating indexes. Exit 0 means no findings with the required unique index and transaction-capable topology; 2 means findings or missing prerequisites; 1 means the audit could not complete. See the [audit/rollback runbook and evidence](docs/verification/M1-SCANS.md).

Run this before any new unique index migration and before deploying the transactional Stop path. Confirm `topology.supportsTransactions` and `indexes.attendanceStudentLectureUnique` are true, and rehearse Stop on synthetic fixtures in the deployment topology. No production connection or migration has been performed here. A standalone server cannot run Stop; provision a replica set before deployment. Pause writes if deployment must be rolled back; do not restore the old independent scan/Stop writes as a workaround.

Lecture `presentStudents` and QR `scannedCount` now derive from Attendance. Stored legacy counters/scan arrays are retained for compatibility/history and are no longer updated by scans; counter mismatch findings can therefore be expected after this change and are not a reason to backfill them on every scan.

Implementation evidence is in [the roadmap](PLAN.md#decision-log): signed QR slots/lifecycle, frozen-roster report APIs, report UI and the deterministic planner are delivered. Audited teacher overrides are delivered behind a default-off server flag; the selected browser-session cutover is also implemented; full milestones and release gates are still open. Named institutional reviewers and external deployment/permission details remain unresolved. [Dependency remediation](docs/verification/M1-DEPENDENCIES.md) supersedes the earlier dependency audit findings; CI rejects high/critical advisories.

## Availability and shutdown

The approved student-token restriction is implemented: `/api/attendance/qr/:sessionId` returns 403 to authenticated students, including for their own cohort. Students scan the teacher's displayed QR; they cannot request its live token from the API. Owner-authorized teacher status/refresh and student attendance marking remain available. See [the security verification](docs/verification/M1-TOKEN-ACCESS.md).

`GET /health/live` returns 200 while the process can serve HTTP. `GET /health/ready` returns 200 only when MongoDB is connected and shutdown has not begun; otherwise it returns 503. Health responses are `no-store`. API requests arriving while disconnected/draining return a safe 503 with `Retry-After: 1`, before body parsing or database query buffering.

Startup awaits MongoDB with a five-second selection/connect timeout before opening the HTTP listener. SIGTERM/SIGINT remove readiness, stop accepting connections, allow admitted requests to finish, and then disconnect MongoDB. Repeated shutdown signals are harmless. A stalled drain is terminated after 30 seconds with a nonzero exit. Use `/health/ready` for traffic admission and `/health/live` for process liveness; allow more than 30 seconds in the deployment termination grace period. Node's 15-second header and 30-second request-receive timeouts bound slow uploads; they are not complete application-handler deadlines.

See [M1 reliability verification](docs/verification/M1-RELIABILITY.md) for the real-process and replica-set checks. Commit completed implementation slices with a descriptive Conventional Commit, preserving the configured author and without agent co-author or AI-attribution trailers.

## Teacher-assisted attendance

Set backend `ATTENDANCE_OVERRIDES_ENABLED=true` to deliberately enable owner-teacher marking and corrections for active/completed lectures with a frozen roster. Each change requires a reason, explicit status and reviewed version; attendance plus audit commit together. The teacher roster provides review/confirmation, conflict reload and owner-only history. Hiding the flag preserves existing changes and audit access. Run the explicit index migration for the new audit-history index before rollout. See [the correction contract and verification](docs/verification/M2-OVERRIDES.md). No live-data rollout has been performed.

## Browser authentication

Sign-in uses revocable HttpOnly cookies, memory-only CSRF tokens and an exact trusted Origin on every unsafe API request. Profile/logout/Your sessions use durable MongoDB authorization; legacy bearer/JWT credentials are rejected. Production cookies use Secure, SameSite=Lax, host-only `__Host-session`, and Path=/. Sessions expire after seven idle days or thirty absolute days; anonymous CSRF bootstrap expires after fifteen minutes. The frontend preserves a valid session during temporary service failure, clears stale private content after authoritative 401 and confirms server-side sign-out before changing local auth state. See [the auth contract/rollout](docs/AUTH-CUTOVER.md) and [session verification](docs/verification/M3-SESSIONS.md).

The explicit migration now includes session and shared auth-counter indexes. Apply it only after a reviewed dry-run in a write-paused window. Existing users must re-login at coordinated frontend/API deployment; rollback preserves cookie sessions/revocation/CSRF and never restores legacy token acceptance. Public teacher registration is denied; the actual institutional invite issuer/provisioning workflow and broader identity/password/recovery protections remain open. No live deployment or migration has been performed.

## Local performance diagnostic

Run `npm run --silent perf:local` for a disposable two-API-process synthetic diagnostic, or add `-- --scenario=classroom --output=/tmp/smart-ams-classroom.json` for the 20×50 scan arrival sample. See [isolation, resource bounds and interpretation](docs/performance/LOCAL-HARNESS.md) and [verification evidence](docs/verification/PHASE10-LOCAL-HARNESS.md). Add `--scenario=classroom --volume=baseline --output=/tmp/smart-ams-baseline.json` for the fixed 10k-user/100k-lecture/1m-attendance fixture; this requires at least 5 GiB available disk. See [full-volume evidence](docs/verification/PHASE10-FULL-VOLUME.md). This tooling does not establish Phase 10 release capacity; sustained-load and managed-topology gates remain open.

Independent local verification on 2026-11-30 confirmed the full pre-load 10,000/100,000/1,000,000 fixture and 1,000/1,000 durable scans (p95 38.06 ms), 50/50 authenticated reads and 40/40 display polls. All four read-route p95 gates passed; student lecture history was 473.03 ms, while an earlier 717.50 ms observation remains unresolved. See [final independent evidence](docs/verification/PHASE10-FULL-VOLUME.md#independent-verification-of-the-final-source). `releaseCapacityProven=false`; these short synthetic samples do not complete Phase 10.

The subsequent [student lecture query slice](docs/verification/STUDENT-LECTURE-QUERY.md) found the missing schema-existing cohort index in the explicit migration. Independent same-fixture comparison reduced page documents examined from 100,000 to 2,006 with identical ordered DTOs; warm six-sample default HTTP p95 fell 400.56→29.78 ms. Add `--diagnostics=student-lectures` to the full-volume command for read-only exact-query probes before timed load. The following burst accepted all 1,000 scans (p95 12.99 ms), with lecture p95 28.91 ms and all local gates true. Manual audited migration on a real database remains unapplied; sustained/managed/recovery/full M4 gates remain open and `releaseCapacityProven=false`.

Run `npm run --silent recovery:local` for the separate bounded 2×10 synthetic logical recovery diagnostic, or `npm run --silent recovery:test` for the serial native/HTTP/SIGINT integration suite. It restores a private temporary archive into a second owned database, checks all native counts/content/indexes before HTTP, and verifies retained sessions/history and stopped-scan identity. Add `-- --volume=baseline` for the fixed 20×50 full fixture (10k users/100k lectures/1m attendance before the fresh scan), requiring at least 15 GiB available disk for both owned databases and the private archive. This manual run stays separate from default CI/small tests. Only that exact opt-in is accepted; URI, target, archive, output and sizing arguments are refused before database work. See the [runbook and limits](docs/performance/LOCAL-RECOVERY.md), [historical small proof](docs/verification/LOCAL-RECOVERY.md) and [full-volume recovery evidence](docs/verification/FULL-VOLUME-RECOVERY.md). Independent full-volume verification matched all 10 collections/1,110,009 documents/28 indexes before target HTTP, with clean resource removal; API 244/web 14 and native/HTTP/signal checks passed. Provider PITR, production backups, RPO/RTO and full recovery/release gates remain open; `releaseCapacityProven=false`.
