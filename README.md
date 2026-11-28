# Smart Attendance

Next.js frontend and Express/Mongoose backend. Start with [PLAN.md](PLAN.md) for milestones and open decisions, [the ADR index](docs/adr/README.md) for architecture, and [execution details](docs/EXECUTION.md) for remaining work.

## Setup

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

The small frontend test suite covers error-message handling; it is not a browser or camera test suite. Production builds enforce TypeScript and ESLint checks. The current `next/font` setup fetches Google font assets during a clean build, so that build needs network access. Existing non-blocking lint warnings and remaining milestone work are recorded in the [initial M1 verification record](docs/verification/M1-INITIAL.md).

These checks do not establish support for 1,000 users, full feature parity, live-data readiness, or publication rights. Those gates remain in the roadmap.

## Database preflight and rollback

From the backend directory, run `npm run audit:data` against an explicitly chosen `MONGODB_URI` using a read-only database identity (or the local `.env`). It prints aggregate counts and capability booleans, never row IDs, names, emails, tokens or the URI. It uses the native driver without loading models or creating indexes. Exit 0 means no findings with the required unique index and transaction-capable topology; 2 means findings or missing prerequisites; 1 means the audit could not complete. See the [audit/rollback runbook and evidence](docs/verification/M1-SCANS.md).

Run this before any new unique index migration and before deploying the transactional Stop path. Confirm `topology.supportsTransactions` and `indexes.attendanceStudentLectureUnique` are true, and rehearse Stop on synthetic fixtures in the deployment topology. No production connection or migration has been performed here. A standalone server cannot run Stop; provision a replica set before deployment. Pause writes if deployment must be rolled back; do not restore the old independent scan/Stop writes as a workaround.

Lecture `presentStudents` and QR `scannedCount` now derive from Attendance. Stored legacy counters/scan arrays are retained for compatibility/history and are no longer updated by scans; counter mismatch findings can therefore be expected after this change and are not a reason to backfill them on every scan.

The current continuation is recorded in [M1-SCANS.md](docs/verification/M1-SCANS.md), including dependency audit findings. Q1/Q2/Q4 and the real institutional privacy owner remain open. Reports, the planner and the token redesign have not been implemented.
