# M1 CSRF bootstrap and anonymous allocation admission

Date: 2026-11-29. This bounded slice protects CSRF bootstrap admission using the existing MongoDB request-counter collection. Distributed edge protection, capacity acceptance and the full M1 milestone remain open.

## Delivered

Trusted-Origin and Fetch Metadata checks run before loading or allocating a bootstrap session or updating an admission counter. A request with a valid browser context reuses its existing CSRF token and consumes a shared quota of 60 bootstrap reads per fixed minute, keyed by its durable public session ID. The raw cookie and token hash are not used as that quota identity. Anonymous and signed-in contexts use this same context policy.

Only a bootstrap request that needs a **new anonymous session** consumes the shared allocation quota of **2000 allocations per client IP per fixed minute**, before session creation. The client IP is Express `req.ip`, derived from the configured `TRUST_PROXY` policy. Unknown forwarding headers cannot select another quota; an explicitly trusted proxy can supply the client address and must overwrite untrusted headers. These are initial guardrails chosen to accommodate the 1000-student campus launch target, not measured capacity or an admission SLA. New arrivals sharing one NAT can still exhaust allocation admission; already valid contexts remain independent of it.

Authenticated student API traffic retains the existing account quotas: 30 scans, 60 QR requests, 180 other reads and 60 other writes per fixed minute. Those requests are not grouped by campus IP, class, department or another campus-wide identity. The existing `api-v1` counter-key shape and security-action exemptions are unchanged. Login/registration attempt limits remain separate.

A small shared admission utility now serves account and bootstrap quotas, retaining atomic upserts and a same-key increment on a duplicate first-insert race. Stored counter fields remain a SHA-256 scoped identity/bucket hash, count and expiry. Hashing minimizes stored identity; it does not make predictable IP addresses anonymous. The existing explicit `request_counter_ttl` migration covers these rows; no new schema, index or startup migration is added. Application operations use the configured Mongoose model and its request-budget guard.

Exhaustion returns no-store 429 with `RATE_LIMITED`, a positive `Retry-After` and fixed guidance to wait before explicitly retrying. Counter-storage failure fails closed with safe 503/retry guidance and request-ID-only logging. Neither response issues, replaces or clears a cookie, creates a session, extends idle lifetime, rotates the session, or automatically replays the HTTP request. Origin denial likewise creates no session or counter. Read-only bootstrap continues to leave valid context activity timestamps unchanged.

## Verification

The initial real-HTTP test run produced **five expected failures and one characterization pass**: missing allocation counters, all 61 context reads admitted, missing independent allocation admission, validator failure returning 200, and absent window counters. The existing Origin/Fetch Metadata denial behavior already passed. After implementation the focused bootstrap/account suites passed 12 tests; anonymous-context and explicit trusted-proxy coverage were then added.

Focused command:

```sh
node --test apps/api/tests/bootstrap-limits.test.js apps/api/tests/request-limits.test.js apps/api/tests/browser-sessions.test.js apps/api/tests/security.test.js apps/api/tests/database-bounds.test.js
```

Result: **49/49 tests passed across five suites**, with zero failures, cancellations or skips, in 19.44 seconds. `git diff --check` passed. This run exercised disposable MongoDB replica sets and synthetic records only; it did not use the application database URI or real student data.

The eight bootstrap cases verify shared admission across two Express apps using one database, two admitted allocations from four concurrent requests near exhaustion, ignored spoofed forwarding headers, explicitly trusted proxy identities, 60 allowed context reads followed by denial for both anonymous and authenticated contexts, unchanged durable session records and CSRF tokens, independence from anonymous allocation exhaustion, zero allocation/counter writes on cross-site denial, fail-closed validator errors with safe logs and no cookies, and clock-controlled next-window recovery without relying on TTL cleanup. Allocation tests first create their own counter row, then seed that owned synthetic row near its limit; they do not create 2001 sessions or measure 2000-request throughput.

Existing suites also verify per-account independence on a shared IP, unchanged logout/session-revocation exemptions, QR Stop availability after polling exhaustion, session lifecycle and public student/teacher registration policy, safe session-lookup failure and application database execution bounds. No frontend source, dependencies or deployment configuration changed. The focused run above did not include browser, build, full repository or hosted CI checks. Final local regression evidence is recorded below.

## Final regression follow-up

After the bootstrap implementation and review, the repository commands were run against the unchanged application/test files:

```sh
npm test
npm run test:browser
```

`npm test` passed **175/175 backend tests across 17 suites** in 51.04 seconds and **11/11 frontend unit tests** in 1.25 seconds, with zero failures, cancellations or skips. `npm run test:browser` passed **55/55 Chromium checks** in 1.4 minutes, including the existing actual Next → Express → disposable MongoDB cookie login/reload/revocation check. The other browser checks use synthetic intercepted fixtures. These local results supersede the focused run's test/browser scope only; they do not establish production capacity or deployment readiness. The final logs were reviewed at `/tmp/sih-bootstrap-all-final.log` and `/tmp/sih-bootstrap-browser-final.log`; these local temporary logs are not committed artifacts.

No frontend source, dependency or deployment configuration changed. Typecheck, lint, production build and hosted CI were not rerun for this slice. Documentation links, the exact staged path set, ignored/local/generated-file exclusions, credential patterns and whitespace are checked before the bounded commit. Full M1, capacity and rollout acceptance remain open.

## Remaining limits and rollout

Fixed windows can admit a doubled burst around the boundary and depend on reasonably synchronized application clocks. TTL cleanup is asynchronous. Per-context quotas do not prevent obtaining multiple contexts; allocation quotas do not prevent clients rotating IPs or distributed bots. Valid-context reads still perform session lookup before admission, and each admitted or denied quota attempt writes a counter. The initial guardrails do not bound every database, CPU, concurrency or ingress cost.

Before deployment, review the actual proxy chain, apply the existing explicit TTL migration in the approved window, measure hot-IP contention, counter growth/write overhead and two-replica classroom behavior against the agreed capacity matrix, and supply edge/bot controls and deployment recovery evidence. No live migration, deployment, real-data import or institution privacy/data approval was performed. Rolling back this slice must preserve durable session authority, Origin/CSRF checks and existing account/auth-attempt policies; admission-storage failure must never become permission to issue an anonymous session.
