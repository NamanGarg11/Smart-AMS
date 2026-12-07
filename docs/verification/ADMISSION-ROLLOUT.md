# Process admission and cohort rollout

Owner: Naman Garg. This slice bounds one API process's admitted request work and
adds attendance-correction canaries. It does not establish production capacity,
student-data approval, backups, onboarding, or completion of the broader roadmap.

## Concurrent work admission

| Environment variable | Default | Accepted integers | Pool |
| --- | --- | --- | --- |
| `API_WORK_MAX_IN_FLIGHT` | 64 | 1–1024 | Ordinary API requests |
| `API_WORK_RESERVED_MAX_IN_FLIGHT` | 16 | 1–128 | Stop QR, logout, logout-all, session revocation |
| `API_AUTH_MAX_IN_FLIGHT` | 4 | 1–64 | POST login and register |

Values must be decimal digit strings, without whitespace or exponent notation.
These independent pools impose a per-process maximum of 84 requests by default.
Each application instance owns its counters; each replica has its own capacity.
They do not replace MongoDB's shared, durable per-minute account/IP quotas or
bound the institution's total workload across replicas. Reserved security actions
still require the normal session, owner/role and CSRF checks. No pool queues work.

API readiness/draining is checked before admission. Saturation returns the
existing unavailable response (`503`, `Retry-After: 1`, `Cache-Control: no-store`)
before CSRF/session reads, body parsing, hashing or controllers. Health routes
remain outside admission. Method/path tricks do not gain access to the reserve.

`trackWork` explicitly wraps asynchronous CSRF/auth middleware and every route
controller. It counts each invocation independently because `next()` can begin a
downstream promise before its upstream caller settles. A permit is released only
once the response has finished/closed **and all tracked promises have settled**.
An HTTP timeout or disconnected client alone cannot free a permit while a
handler, database call or password hash is still running. Body parsers and
validators may yield between wrappers; a later wrapped entry after closure is
denied. Do not detach asynchronous work from a handler's returned promise. Keep
request-budget/database fences: the admission wrapper is a capacity boundary,
not cancellation of an already dispatched operation. New asynchronous middleware
that does costly work must also be wrapped. No private Express stack is modified.

Operational signals: observe admission `503` rate by path, request latency and
`504` rate, process RSS/event-loop utilization, Mongo pool wait/timeouts and Stop
latency during load. There is no new metrics service. Tune caps only after local
and deployment-specific measurements. Rollback uses the previous deployment;
raising caps is not a substitute for identifying a saturated database or hash
pool. Removal review: retained until a measured alternative bounds actual work.

## Feature registry

| Flag/configuration | Owner | Default and cohort | Success metric | Rollback | Removal review |
| --- | --- | --- | --- | --- | --- |
| `ATTENDANCE_OVERRIDES_ENABLED` | Naman Garg | false; true preserves legacy global enable when no allowlist is supplied | Reviewed corrections have one matching audit and no unauthorized mutation; inspect error/conflict rate | false hides mutation/UI; history remains readable | Pending pilot evidence and institution approval |
| `ATTENDANCE_OVERRIDES_COHORTS` | Naman Garg | absent means no cohort restriction; optional JSON array of exact `{ "class": "BSc", "section": "A" }` pairs | Eligible teacher roster and mutation agree; no out-of-cohort successes | empty array disables all cohorts, or global false | Pending pilot evidence; remove canary after approved rollout |
| `ATTENDANCE_OVERRIDES_LECTURE_IDS` | Naman Garg | absent means no lecture restriction; optional JSON array of 24-hex lecture IDs | Same as cohort gate, measured on persisted lecture IDs | empty array disables all lectures, or global false | Pending pilot evidence; remove canary after approved rollout |
| `TEACHER_INVITES_ENABLED` | Naman Garg | false; reserved for institution onboarding slice | Not evaluated in this slice | false | Pending onboarding implementation and review |

Allowlist values are parsed as exact JSON; invalid JSON, wrong shapes, extra
cohort fields, empty/whitespace-padded labels, malformed IDs, duplicates or over
1000 entries fail startup. IDs are canonicalized to lowercase. Empty arrays allow
nothing. When both allowlists exist they **intersect**, and the global flag must
also be true. Eligibility comes from the stored lecture's class, section and ID,
not client-submitted fields. Owner and lecture-lifecycle checks remain mandatory.
The roster DTO and correction service use the same policy helper. Mutation
service callers must pass explicit policy; omission fails closed. The policy includes
frozen-roster, deleted and active/completed checks. Rolling back a flag does not
hide audited history or undo corrected attendance.

No feature flag weakens session authentication, authorization, CSRF, audit
integrity or the pinned QR policy (students cannot fetch live teacher QR tokens).

## Verification

Verified on 2026-12-07 with synthetic fixtures and owned temporary MongoDB:

- New admission and cohort suites plus direct correction-service regression:
  `node --test --test-concurrency=1 apps/api/tests/feature-cohorts.test.js apps/api/tests/work-admission.test.js apps/api/tests/attendance-correction-service.test.js` — 27/27 passed.
- Focused existing regressions from `apps/api`:
  `node --test --test-concurrency=1 tests/browser-sessions.test.js tests/overrides.test.js tests/query-qr-services.test.js tests/attendance-correction-service.test.js tests/request-budget.test.js tests/request-limits.test.js` — 62/62 passed.
- API security-header and CORS/proxy/readiness regression:
  `node --test apps/api/tests/http.test.js` — 12/12 passed.
- `git diff --check` — passed.

New cases verify actual delayed controller database calls, CSRF/session reads,
authentication reads and password hashing retain permits after timeout; abort,
nested `next`, late entry, error release, independent apps, bounded method-specific
reserve, no DB/cookie on rejection, Stop/health availability, drain, strict config,
canary DTO/mutation agreement and readable audit/history after rollback. Encoded
valid UUID parameters retain the reserve; encoded static paths and slash tricks
do not. RED tests observed outside-canary DTO exposure and missing capacity
rejection before integration, and encoded-ID reserve rejection before correction.

The API sets the same browser policy as Next before CORS, readiness and route
handling, since responses forwarded by Next rewrites can omit frontend-configured
headers: `nosniff`, strict-origin referrer policy, CSP frame/object/base directives,
and camera-self/no-microphone/no-geolocation permissions. HTTP tests cover normal,
readiness-rejected and CORS-rejected responses. No HSTS is emitted for unverified
HTTP/TLS deployment settings; scanner WASM and Next hydration are not constrained
by an unverified script-src rule. Browser verification belongs to the accessibility
slice.

These checks verify behavior, not production throughput or rollout approval.
Sustained capacity, deployment measurements and institutional approvals remain
separate evidence requirements.
