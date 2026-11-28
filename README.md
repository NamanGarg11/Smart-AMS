# Smart Attendance

Next.js frontend and Express/Mongoose backend. Start with [PLAN.md](PLAN.md) for milestones and open decisions, [the ADR index](docs/adr/README.md) for architecture, and [execution details](docs/EXECUTION.md) for remaining work.

## Setup

New QR sessions require the separate signing-key configuration in [QR-KEYS](docs/QR-KEYS.md). Replace the `.env.example` placeholder with a locally generated key or an injected hosting secret. Production startup rejects missing/invalid QR keys.

The initial checks used Node 22.23.5 and npm 12.2.2. Install each application from its lockfile:

```sh
cd smart-attendance-backend
npm ci
```

```sh
cd smart-attendance-frontend
npm ci
```

Copy each application's `.env.example` to `.env` or `.env.local` as appropriate and replace placeholders locally. Never commit real credentials. The application database must be a MongoDB replica set: stopping a QR session updates the session and lecture transactionally. A standalone MongoDB server does not support that operation. A managed replica-set connection can be used instead of the local example.

Run `npm run dev` in each application directory. The frontend defaults to port 3000; the API defaults to 5000. Set `CORS_ORIGINS` to comma-separated exact frontend origins, for example `http://localhost:3000,http://127.0.0.1:3000`. Development defaults to those two local origins; production requires an explicit list and rejects startup without it. Include the deployed frontend origin explicitly. Paths, trailing slashes, wildcards and credentials are rejected. CORS does not replace authentication.

`TRUST_PROXY` defaults to empty (forwarded client IPs ignored). Behind a reverse proxy, list only its actual IPs/CIDRs or a suitable Express subnet name such as `loopback`. The proxy must overwrite untrusted forwarding headers; verify the full ingress path before IP-based rate limiting. Boolean trust, numeric hop counts and all-address CIDRs are rejected. Do not copy a proxy subnet from another deployment.

## Checks

Report APIs use completed lectures with frozen eligible rosters; present + late count as attended. Legacy/orphan records remain visible with coverage warnings; unknown teacher denominators return null. See [the report contract and verification](docs/verification/M2-REPORTS.md). `npm run audit:boundaries` in the backend produces read-only aggregate review counts without changing attendance. The student dashboard now includes the deterministic “Can I skip?” planner; report pages show coverage warnings and history pagination. [Planner/UI verification](docs/verification/AI1-PLANNER.md) records the remaining limits.

From `smart-attendance-backend`:

```sh
npm test
```

This starts a disposable MongoDB 8.2.6 replica set and loopback HTTP server using synthetic fixtures. It does not connect to the application's configured database. The first run downloads a platform binary to `/tmp/sih-mongodb-binaries`; it needs download access, compatible MongoDB system libraries, and permission to start local processes/listeners. Later runs reuse that binary. The [CI workflow](.github/workflows/checks.yml) caches it by MongoDB version, runner architecture and Ubuntu version, alongside npm lockfile caches. Hosted CI has not yet been run; local evidence is below.

From `smart-attendance-frontend`:

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

The small unit suite covers error-message handling. For Chromium UI smoke checks, install its browser with `npx playwright install chromium`, then run `npm run test:browser`. Browser checks use synthetic intercepted API fixtures, not real student data or camera hardware. Production builds enforce TypeScript and ESLint checks. The current `next/font` setup fetches Google font assets during a clean build, so that build needs network access. Existing non-blocking lint warnings and remaining milestone work are recorded in the [initial M1 verification record](docs/verification/M1-INITIAL.md).

These checks do not establish support for 1,000 users, full feature parity, live-data readiness, or publication rights. Those gates remain in the roadmap.

## Database preflight and rollback

Index creation is now explicit: pause writes, run backend `npm run migrate:indexes` for a read-only preview, resolve findings, then use `npm run migrate:indexes -- --apply` for the reviewed index changes. This includes existing account uniqueness as well as attendance/session invariants. Do not start a fresh application database without this migration. Run `npm run reconcile:sessions` in bounded batches for expiry recovery before auditing stale active sessions. See [the QR implementation evidence](docs/verification/M1-QR.md) for migration order and remaining limitations. No live migration has been performed.

From the backend directory, run `npm run audit:data` against an explicitly chosen `MONGODB_URI` using a read-only database identity (or the local `.env`). It prints aggregate counts and capability booleans, never row IDs, names, emails, tokens or the URI. It uses the native driver without loading models or creating indexes. Exit 0 means no findings with the required unique index and transaction-capable topology; 2 means findings or missing prerequisites; 1 means the audit could not complete. See the [audit/rollback runbook and evidence](docs/verification/M1-SCANS.md).

Run this before any new unique index migration and before deploying the transactional Stop path. Confirm `topology.supportsTransactions` and `indexes.attendanceStudentLectureUnique` are true, and rehearse Stop on synthetic fixtures in the deployment topology. No production connection or migration has been performed here. A standalone server cannot run Stop; provision a replica set before deployment. Pause writes if deployment must be rolled back; do not restore the old independent scan/Stop writes as a workaround.

Lecture `presentStudents` and QR `scannedCount` now derive from Attendance. Stored legacy counters/scan arrays are retained for compatibility/history and are no longer updated by scans; counter mismatch findings can therefore be expected after this change and are not a reason to backfill them on every scan.

Implementation evidence is in [the roadmap](PLAN.md#decision-log): signed QR slots/lifecycle, frozen-roster report APIs, report UI and the deterministic planner are delivered. Audited teacher overrides are delivered behind a default-off server flag; the selected browser-session cutover remains next; full milestones and release gates are still open. Named institutional reviewers and external deployment/permission details remain unresolved. Existing dependency audit findings are recorded in [M1-SCANS.md](docs/verification/M1-SCANS.md).

## Availability and shutdown

The approved student-token restriction is implemented: `/api/attendance/qr/:sessionId` returns 403 to authenticated students, including for their own cohort. Students scan the teacher's displayed QR; they cannot request its live token from the API. Owner-authorized teacher status/refresh and student attendance marking remain available. See [the security verification](docs/verification/M1-TOKEN-ACCESS.md).

`GET /health/live` returns 200 while the process can serve HTTP. `GET /health/ready` returns 200 only when MongoDB is connected and shutdown has not begun; otherwise it returns 503. Health responses are `no-store`. API requests arriving while disconnected/draining return a safe 503 with `Retry-After: 1`, before body parsing or database query buffering.

Startup awaits MongoDB with a five-second selection/connect timeout before opening the HTTP listener. SIGTERM/SIGINT remove readiness, stop accepting connections, allow admitted requests to finish, and then disconnect MongoDB. Repeated shutdown signals are harmless. A stalled drain is terminated after 30 seconds with a nonzero exit. Use `/health/ready` for traffic admission and `/health/live` for process liveness; allow more than 30 seconds in the deployment termination grace period. Node's 15-second header and 30-second request-receive timeouts bound slow uploads; they are not complete application-handler deadlines.

See [M1 reliability verification](docs/verification/M1-RELIABILITY.md) for the real-process and replica-set checks. Commit completed implementation slices with a descriptive Conventional Commit, preserving the configured author and without agent co-author or AI-attribution trailers.

## Teacher-assisted attendance

Set backend `ATTENDANCE_OVERRIDES_ENABLED=true` to deliberately enable owner-teacher marking and corrections for active/completed lectures with a frozen roster. Each change requires a reason, explicit status and reviewed version; attendance plus audit commit together. The teacher roster provides review/confirmation, conflict reload and owner-only history. Hiding the flag preserves existing changes and audit access. Run the explicit index migration for the new audit-history index before rollout. See [the correction contract and verification](docs/verification/M2-OVERRIDES.md). No live-data rollout has been performed.
