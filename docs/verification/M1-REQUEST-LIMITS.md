# M1 shared authenticated request admission

Date: 2026-11-29. This bounded slice adds per-account API admission without a new service or dependency. It does not complete distributed abuse protection, capacity verification or the full M1 milestone.

## Delivered

After loading the durable session and current user, authentication checks a Mongo-backed fixed-window quota before session touching, role/route work or business writes. The account key groups every session and application instance for that account. No quota groups a campus by its shared IP.

| Per-account group | Requests per fixed minute |
| --- | --- |
| Attendance scan attempts | 30 |
| QR status/refresh and other QR paths except Stop | 60 |
| Other GET/HEAD reads | 180 |
| Other writes, including QR Stop/start | 60 |

These values are initial guardrails, not benchmark-derived capacity promises. Case and trailing-slash aliases use the same quota group. Authenticated sign-out, sign-out-all and own-session revocation are exempt so quota exhaustion does not prevent ending access. Session-ID matching uses the already validated/decoded route parameter, including a percent-encoded UUID. QR polling cannot consume the separate write quota used by Stop.

Counter increments are atomic upserts with the existing unique `_id` constraint; a first-insert race retries incrementing the same counter. The SHA-256 counter key contains a versioned scope, account identity, group and minute bucket. Stored fields contain only that pseudonymous key, count and expiry, without raw identity, IP, cookie, token or request path. Hashing is minimization, not a claim of anonymization.

Exhaustion returns no-store 429 with `RATE_LIMITED` and a positive `Retry-After`. Admission-storage failure fails closed with safe 503/retry guidance and a request-ID-only log. Neither path clears or replaces the session cookie, touches the session, dispatches the protected controller or automatically replays a mutation. The explicit migration adds `request_counter_ttl` on `expiresAt`; startup never creates that index. Review dry-run/apply in the approved deployment window as for existing migrations.

## Verification

The four initial regressions failed before implementation: all 181 requests across two apps succeeded, read exhaustion never blocked, scan exhaustion never blocked and a validator-induced counter-storage failure still allowed protected work. They passed after adding shared admission. Additional red/green checks reproduced a case/trailing-slash alias switching groups, QR Stop blocked by polling exhaustion and percent-encoded session revocation missing the security exemption; all were corrected.

Tests use two independent Express app instances with one disposable replica set and synthetic accounts. Of 181 concurrent reads for one account, exactly 180 succeed and one is denied; another student on the same loopback IP retains its quota. They check safe headers/bodies, counter minimization, read/scan separation, revocation after exhaustion, independent Stop admission and storage recovery. Quota tests freeze only `Date.now()` to keep the minute window stable across assertions. The migration test verifies the named TTL index and idempotent reapplication.

The first full run exposed fixture accumulation and two earlier assertions counting all database writes. Fixtures now clear only their disposable request counters between tests. Scan/display assertions continue to require one attendance insert and zero session/lecture/token-rotation business writes while explicitly excluding the new admission counter collection. Each authenticated request intentionally adds a separate per-account counter update; its database cost must be measured. Those intermediate failures are not counted as final success.

Final local verification on Node 22.23.5/npm 12.2.3: **142 backend tests, 11 frontend unit tests and all 55 Chromium checks passed**, with no failures, cancellations or skips. The browser suite includes real same-origin session integration. Local documentation links (212), staged-content/ignored-file checks and whitespace checks passed. Independent review findings about encoded revocation and unstable test windows were fixed; follow-up review found no remaining actionable issues. Dependencies and frontend source/configuration did not change, so previously passing audits/type/lint/build checks were not repeated. Hosted CI and live deployment were not run.

## Remaining protection and rollout

Authoritative authentication still reads MongoDB before admission; these quotas do not protect every database/CPU cost or unauthenticated traffic. Existing login/registration counters remain separate. Anonymous session allocation/CSRF bootstrap, edge/bot/credential-stuffing controls and shared concurrency budgets remain open. Exempt revocation endpoints still require current authorization, unsafe-request Origin/CSRF checks and bounded database stages; exemptions do not grant access.

Fixed windows can admit a doubled burst around a boundary and depend on reasonably synchronized app clocks. TTL deletion is asynchronous; new buckets do not depend on immediate cleanup. Production must apply the TTL index and measure growth, write overhead, hot accounts and the required two-replica classroom load. The two-app fixture verifies shared counters, not process-failure or deployment capacity behavior.

No real data, live migration, hosting purchase or deployment was performed. Roll back admission middleware/model wiring and its migration addition together if needed, leaving session authority/CSRF, existing auth-attempt limits and audit/idempotency policies intact. Do not automatically drop the TTL index or turn an admission-storage failure into allowed protected work.
