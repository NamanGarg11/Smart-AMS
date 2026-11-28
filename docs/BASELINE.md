# Baseline inspection and compatibility inventory

Inspection snapshot: 2026-11-27. This records the pre-implementation checkout, not the current completion status. Later M1 work may resolve findings or install dependencies; verification results belong in execution evidence. Source line numbers may move.

See the [initial M1 verification record](verification/M1-INITIAL.md) for subsequent changes and observed checks.

## Repository history snapshot

- Removed the checkout's connection to `git@github.com:realutkarshh/SIH-Project.git` and replaced its 14-commit history with a fresh local `main` history.
- Initial commit: `233e2fe146e6a275bd9102ae672791fdc528e662`, authored by `Naman Garg <namangarg09810@gmail.com>`.
- Verified SHA-256 equality for all 120 original tracked files after reset.
- Original Git metadata and the file hash manifest are backed up outside the project at `/tmp/sih-git-backup-c4qkjg8b`. This is temporary recovery storage; copy it to durable private storage if retention is needed.
- No upstream GitHub repository was modified or deleted. No replacement remote has been configured because no destination was supplied.
- Git identity/history changes do not establish exclusive copyright ownership. Preserve applicable license and attribution notices. The backend package declares ISC; a complete provenance/license review is still needed before redistribution.
- A root `.gitignore` excludes local agent configuration, credentials, dependencies, and generated output from future broad staging. Contributor rights and notices remain a publication gate; see [ADR-012](adr/012-privacy-and-provenance.md).

## Documentation discovery

### Evidence inspected

Read both package manifests and lockfiles, frontend configuration and README, every backend source file, frontend page entry points, auth context, API adapter, shared types, QR components, and navigation. The only application README is the frontend's generated Next.js starter documentation. No automated tests or CI workflow were found in the inspected project.

Lockfile-resolved versions include Next.js 15.5.3, React 19.1.0, Express 5.1.0, Mongoose 8.18.1, Axios 1.12.1, and `@yudiel/react-qr-scanner` 2.3.1. These describe this checkout; they are not recommendations to keep those exact versions indefinitely.

At the inspection snapshot, dependencies were not installed. At the inspection snapshot, no application build, lint run, database inspection, runtime reproduction, vulnerability scan, or load test had been performed. The findings below are static code evidence. Production configuration, traffic, database topology, data volumes, real indexes, and service objectives remain unknown.

### Documentation to read before implementation

| Reference | Verified pattern and use | Guard |
| --- | --- | --- |
| [Mongoose 8 transactions](https://mongoosejs.com/docs/8.x/docs/transactions.html) | `connection.transaction(async session => ...)`; attach the session to every participating operation. | Await operations sequentially inside a transaction; do not use `Promise.all` there. Verify signatures against installed 8.18.1 declarations. |
| [MongoDB transaction prerequisites](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/) | Multi-document transactions require a replica set or supported sharded deployment. | A standalone database cannot silently serve as the transaction-enabled production/test environment. |
| [Mongoose 8 lean queries](https://mongoosejs.com/docs/8.x/docs/tutorials/lean.html) | Read-only queries may use `.select(...).lean()` to avoid document hydration. | Lean results omit document methods/getters/virtuals; explicitly serialize required computed fields. |
| [MongoDB TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/) | `expireAfterSeconds` cleans up retained session documents. | TTL is asynchronous cleanup, not authorization, session expiry, or a lecture-state transition. |
| [Next.js 15 TypeScript configuration](https://nextjs.org/docs/15/app/api-reference/config/next-config-js/typescript) | Production builds normally reject TypeScript errors. | Remove `ignoreBuildErrors`; run explicit type/lint checks regardless of framework defaults. |
| [Scanner 2.3.1 README](https://github.com/yudielcurbelo/react-qr-scanner/blob/v2.3.1/README.md) | `onScan(detectedCodes: IDetectedBarcode[])`; each detected code has `rawValue`. | Do not assume `.text`, a plain string callback, or APIs from a newer scanner release. |
| [Express production security](https://expressjs.com/en/advanced/best-practice-security/) | Boundary validation, secure headers, TLS, safe error handling, and abuse protection. | Apply rate limits to the deployed topology; process-local counters do not enforce a global limit across replicas. |
| [RFC 9700 refresh-token protection](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14) | Conditional mobile/third-party JWT option only: rotation/replay detection informs refresh-family design. | Apply the security pattern without claiming this password-login application is an OAuth authorization server. |
| [JWT security practices, RFC 8725](https://www.rfc-editor.org/rfc/rfc8725.html) | Explicit algorithm, issuer, audience and token-type validation. | Never derive the allowed verification algorithm or remote key location from an untrusted token. |
| [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) | Secure cookie lifecycle, session revocation and CSRF controls. | SameSite and CORS alone do not replace CSRF protection for cookie-authenticated operations. |
| [Transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) | Persist a domain change and its event atomically, then process retryably. | The reference illustrates a pattern; implement it with this project's MongoDB transactions rather than copying its AWS/SQL infrastructure. |
| [Redis expiry](https://redis.io/docs/latest/commands/expire/) | Conditional Redis only: bounded cache expiry and documented atomic coordination. | Cache data is disposable; do not use cache TTL as durable authorization or attendance state. |
| [MongoDB shard-key design](https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/) and [unique-index restrictions](https://www.mongodb.com/docs/manual/core/index-unique/) | Evaluate routing, distribution and unique-key compatibility before any sharding migration. | Sharding does not automatically remove a single QR-session document's write contention. |
| [Next.js 15 metadata](https://nextjs.org/docs/15/app/api-reference/functions/generate-metadata), [sitemap](https://nextjs.org/docs/15/app/api-reference/file-conventions/metadata/sitemap), [robots](https://nextjs.org/docs/15/app/api-reference/file-conventions/metadata/robots) | Server metadata exports and typed public URL discovery. | Keep metadata exports in server page/layout modules and keep private URLs out of sitemaps. |
| [Google AI search guidance](https://developers.google.com/search/docs/appearance/ai-features), [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies), [noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing) | Crawlable truthful public text, consistent structured data, explicit indexing controls. | No guaranteed ranking/citation, special AI schema, or required AI text file. Authentication protects private data. |
| [Core Web Vitals](https://web.dev/articles/vitals) | Measure LCP, INP and CLS at the 75th percentile, separately for mobile/desktop. | Lab scores do not prove field performance or search ranking. |

Allowed starting APIs/patterns: existing `express.Router`, role middleware, Mongoose models/queries/conditional updates/transactions, the existing Axios instance, installed validation tools, `QRCode.toDataURL`, and the versioned scanner callback above. For APIs not verified here, read the exact installed version's documentation/types before coding.

### Existing patterns worth retaining

- `smart-attendance-backend/routes/lecture.js:20`: authenticated route composition.
- `smart-attendance-backend/controllers/lectureController.js:225`: teacher ownership check to centralize.
- `smart-attendance-backend/controllers/attendanceController.js:42`: student cohort authorization to reuse.
- `smart-attendance-backend/models/Attendance.js:96`: existing unique student/lecture constraint.
- `smart-attendance-backend/models/User.js:76`: password hashing and safe serialization; retain their behavior during extraction.
- `smart-attendance-backend/controllers/lectureController.js:338`: existing QR payload/image/timing contract.
- `smart-attendance-frontend/src/lib/api.ts:7`: single transport seam to strengthen.
- `smart-attendance-frontend/src/components/layout/Navigation.tsx:24`: canonical role-specific route destinations.
- `smart-attendance-frontend/src/app/teacher/attendance/[lectureId]/page.tsx:62`: independent reads already run together; use this pattern outside transactions.

### Exit criteria

- [ ] Install reproducibly from both lockfiles with `npm ci`; record Node/npm versions and establish a supported runtime baseline.
- [ ] Inventory environment variable names and provide placeholder-only `.env.example` files; never copy production secret values.
- [ ] Record actual lint/type/build failures separately from network, missing environment, or unavailable database failures.
- [ ] Establish a local replica-set test database and a staging environment with disposable data.
- [ ] Document deployed origins, database/index state, data volume, and current traffic before deciding capacity changes.
- [ ] Capture representative API responses and screenshots for the workflows below.
- [ ] Review dependency advisories and supported versions using official release/security notices; patch verified issues in isolated changes with regression checks.
- [ ] Confirm hosting/budget/domain, teacher onboarding and attendance policies from the [seven decisions](../PLAN.md#seven-unanswered-decisions); resolve brand identity before publishing canonical URLs or public claims.
- [ ] Baseline public-page metadata/content/indexing and record current seven-day JWT/no-refresh behavior before migration.

## Feature and compatibility inventory

### Frontend workflows

| Area | Existing routes and behavior to preserve |
| --- | --- |
| Public | `/`, `/about`: marketing content, animations, navigation, responsive layout. |
| Authentication | `/auth/register`, `/auth/login`: teacher/student signup, conditional student class/section, email/password login, show password, persistent login and logout. |
| Teacher dashboard | `/teacher/dashboard`: summary cards, recent lectures, shortcuts. Correct inaccurate totals while keeping their purpose. |
| Lecture management | `/teacher/create-lecture`, `/teacher/lectures`: lecture fields, listing/status, start QR, View QR, attendance link. |
| QR presentation | `/teacher/qr-session/[sessionId]`: QR image, rotating token, countdown, stop, close/fullscreen, refresh/reload. |
| Teacher attendance | `/teacher/attendance/[lectureId]`: full cohort roster, present/absent/late display and filters, statistics, CSV, print. |
| Student dashboard | `/student/dashboard`: today's lectures, statistics and recent attendance. |
| Student lectures | `/student/lectures`: date filter, Today shortcut, cohort lecture list. |
| Student scanning | `/student/scan`: start/stop camera, processing feedback, recent scan messages, manual QR-text fallback. |
| Student history | `/student/history`: attendance records and summary statistics. |

Disabled settings controls are not an implemented settings feature. Lecture update/delete and report APIs must remain supported even though complete corresponding UI workflows were not found.

### API contract inventory

All paths below are existing contracts. Keep method/path, documented request fields and successful response nesting while adding compatible fields as needed. Capture fixtures before moving code; explicitly test intended error corrections.

| Method/path | Current access and purpose |
| --- | --- |
| `POST /api/auth/register` | Public; user fields and role; returns `data.user`, `data.token`. |
| `POST /api/auth/login` | Public; email/password; returns `data.user`, `data.token`. |
| `GET /api/auth/profile` | Authenticated; returns `data.user`. |
| `POST /api/auth/logout` | Authenticated; success response, currently no token revocation. |
| `POST /api/lectures` | Teacher; create a lecture. |
| `GET /api/lectures` | Teacher; paginated own lectures, status/class filters. |
| `GET /api/lectures/student` | Student; paginated cohort lectures, date filter. |
| `GET /api/lectures/:id` | Authenticated; ownership/cohort-scoped lecture detail. |
| `PUT /api/lectures/:id` | Owning teacher; update eligible lecture fields. |
| `DELETE /api/lectures/:id` | Owning teacher; remove a non-active lecture. |
| `POST /api/lectures/:id/start-qr` | Owning teacher; session/image/payload/timing; 60,000 ms duration and 6,000 ms refresh interval. |
| `POST /api/qr/refresh/:sessionId` | Teacher; rotate QR token/image. Add consistent ownership enforcement. |
| `POST /api/qr/stop/:sessionId` | Owning teacher; stop session and complete lecture. |
| `GET /api/qr/status/:sessionId` | Teacher; session state/count/timing. Add ownership enforcement. |
| `POST /api/attendance/mark` | Student; `{ qrData: string }`; returns attendance and lecture summary. |
| `GET /api/attendance/student` | Student; own history, statistics, pagination, date/subject filters. |
| `GET /api/attendance/student/:studentId` | Teacher; selected student's history; scope needs explicit policy. |
| `GET /api/attendance/lecture/:lectureId` | Owning teacher; lecture roster and statistics. |
| `GET /api/attendance/report` | Teacher; own lecture reports with date/class/section/subject filters. |
| `GET /api/attendance/qr/:sessionId` | Student; latest QR payload/token. Retain route during compatibility work; review exposure policy below. |

Also preserve the root API information route, but replace its hardcoded database status with truthful status or a non-health informational response.

## Planned contracts are separate from the baseline

Existing authentication URLs remain; the session contract depends on [ADR-006](adr/006-session-design.md). Duplicate attendance attempts return the existing authorized record under [ADR-004](adr/004-attendance-idempotency.md); no client key, request fingerprint, receipt or extra idempotency index is planned. Teacher override/audit endpoints and AI tools are separate product additions.

## Verified problems at inspection

References are to the unchanged baseline; line numbers may move during implementation.

| Priority | Evidence | Consequence and planned response |
| --- | --- | --- |
| P0 | `smart-attendance-backend/middleware/auth.js:9`, `:28`, `:41`; `middleware/validation.js:11` | Logs expose bearer headers/tokens/claims; rejected input values can expose passwords. Remove/redact sensitive values before adding observability. |
| P0 | Backend `controllers/qrController.js:7`, `:71` | QR refresh/status check role without session ownership. Reuse owner policy and test cross-teacher access. |
| P0 | Backend `controllers/lectureController.js:241` | Update passes unrestricted `req.body` into a model update. Allowlist editable fields; protect owner, status and counters. |
| P0 | Backend `controllers/attendanceController.js:64`, `:83`, `:93` | Attendance, session scan array, and lecture counter update independently. Failures/retries yield partial results. Establish one authority and transactional lifecycle protection. |
| P0 | Backend `utils/qrGenerator.js:3`, `:133`, `:141` | `Lecture` is referenced without import after session deactivation. Stop can leave inconsistent state. Add a failure regression and unify terminal transitions. |
| P1 | Backend `controllers/lectureController.js:331`, `:363`, `:375`; `utils/qrGenerator.js:8`, `:41` | Read-then-write start/rotation races. Enforce conditional transitions and one live session per lecture. |
| P1 | Backend `controllers/attendanceController.js:168`, `:179`, `:198`, `:215` | Subject filter runs after pagination; aggregation array treated as object; totals reflect page length. Fix query order, aggregation shape and counts. |
| P1 | Backend `controllers/attendanceController.js:393` | Reports hardcode absent to zero and use scan count as denominator. Define/report the eligible population consistently. |
| P1 | Backend `server.js:44`, `:58`, `:90` | HTTP starts before DB connection completes; information endpoint claims connected regardless. Await startup and add real readiness/shutdown. |
| P1 | Frontend `next.config.ts:5` | Lint and TypeScript failures are ignored in builds. Remove bypasses after fixing the baseline, enforce CI gates. |
| P1 | Frontend `components/student/QRScanner.tsx:24` | Callback parsing disagrees with scanner 2.3.1's detected-code array API. Use typed `rawValue` adapter. |
| P1 | Frontend `app/teacher/lectures/page.tsx:288`; `app/teacher/qr-session/[sessionId]/page.tsx:20` | View QR uses lecture ID as session ID; initial status lacks the image the display requires. Add a compatible active-session identifier and proper display DTO. |
| P1 | Frontend `components/teacher/QRDisplay.tsx:16`, `:24`, `:61` | Assumes active state, allows overlapping async polling, resets timers on QR changes. Make server time/state authoritative and polling cancellable. |
| P1 | Frontend `app/auth/login/page.tsx:31`; `components/landing/navbar.tsx:51`, `:120` | Students redirected to teacher dashboard; several navigation destinations do not exist. Centralize valid routes. |
| P1 | Frontend `context/AuthContext.tsx:25` | Any profile failure deletes credentials, including a temporary outage. Distinguish invalid authentication from transient failure. |
| P2 | Frontend `app/teacher/dashboard/page.tsx:35`; history/list pages | Dashboard totals derive from a small page/hardcoded zero; lists cap at 20/50 without controls. Use full filtered aggregates and accessible pagination. |
| P2 | Frontend `app/layout.tsx:4`; `context/AuthContext.tsx` | Sonner renderer and hot-toast callers disagree. Consolidate the existing notification path. |
| P2 | Frontend `app/teacher/attendance/[lectureId]/page.tsx:93` | CSV cells are not correctly escaped or spreadsheet-safe. Preserve downloads with a tested encoder. |
| P2 | Backend `models/QRSession.js:59`, `:75`, `:77`, `:80` | Growing duplicated scan array and overlapping index declarations. Inspect actual indexes; migrate redundant state safely. |
| P2 | Backend `controllers/lectureController.js:292`; `controllers/attendanceController.js:179` | Deleting a lecture strands attendance that history later hides. Preserve attendance snapshots and define deletion semantics. |
| P1 | Backend `controllers/authController.js:5`, `:213`; frontend `context/AuthContext.tsx:44`, `:59` | One seven-day JWT, no refresh/session records and a no-op server logout. Replace through the explicit opaque-session/JWT choice in ADR-006; server logout must actually revoke access. |
| P2 | Frontend `app/layout.tsx:14`; `app/about/page.tsx:20`; landing components | Generic ERP metadata, an unrelated Vidhya AI learning-product description, missing-route calls to action, and unverified features/statistics undermine discovery. Correct visible content and structured metadata together. |
