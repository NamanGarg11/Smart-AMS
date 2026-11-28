# Browser session cutover and rollback

This is the selected browser-only launch contract. The bearer/JWT verifier and token responses are retired together with the localStorage client. Every existing user must sign in again. No native/third-party JWT integration is supported by this release.

## Configuration

Production `APP_ORIGIN` must be the exact HTTPS browser origin, for example `https://attendance.example.com`. Production CORS is derived from it; if `CORS_ORIGINS` is supplied it must contain only that same origin. This is also the unsafe-request Origin authority. An arbitrary forwarded Host header never chooses trusted origins. Set `TRUST_PROXY` only to actual ingress subnets, with forwarding headers overwritten at ingress.

The browser always calls same-origin `/api`. Frontend `API_PROXY_TARGET` is a server-side backend origin used by the Next rewrite (local default `http://127.0.0.1:5000`). A production ingress can route `/api` directly instead. Preserve Cookie, Set-Cookie, Origin and CSRF headers. Disable caching for private API responses; allow credentials only on the selected application origin. Remove legacy `NEXT_PUBLIC_API_URL` and `JWT_SECRET`; neither is used for authentication. QR signing secrets remain separate and required for new QR sessions.

Development uses `attendance_session` with HttpOnly, SameSite=Lax and Path=/. Production uses host-only `__Host-session` with those attributes plus Secure, no Domain, and Path=/. Configure local `APP_ORIGIN` to the exact frontend URL you actually use (localhost and 127.0.0.1 are different origins). Split-site cookies/CORS are not a supported shortcut to this same-origin contract.

## Durable sessions and CSRF

Cookie IDs contain 256 random bits. MongoDB stores only SHA-256 ID hashes plus separate public management UUIDs, user references, credential/version bindings, timestamps and revocation state. Raw IDs, CSRF tokens, passwords, session hashes and request cookies are not returned by session listing or logged. Current role/password/disabled state is checked on every authorized request; mismatch durably revokes that session. Logout-all advances a user epoch and revokes existing sessions transactionally with a user write also used by login.

Idle expiry is seven days, absolute expiry thirty days. Activity renewal is coarsened to at most once per five minutes per session and cannot extend absolute lifetime. Queries enforce both expiry boundaries independently of eventual TTL cleanup. Anonymous CSRF sessions expire after fifteen minutes. Login/registration rotate IDs and revoke the previous browser session; focus/reload bootstrap keeps a valid session stable across tabs.

`GET /api/auth/csrf` returns an HMAC-SHA256 CSRF token derived from the unpredictable cookie secret and a fixed domain string. Only the client memory holds the returned token. Every unsafe `/api` request, including login, registration, logout and future routes, needs the matching `X-CSRF-Token` plus an exact allowed Origin; cross-site fetch metadata is rejected. CSRF errors clear the client's stale in-memory token but never automatically replay mutations. This follows the session-binding/custom-header and Origin principles in the official [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) and [session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Profile/CSRF/login responses can deliver the current CSRF token, but never an authentication bearer token. Private APIs are no-store. Missing/expired/invalid authentication is 401; unavailable session authority is 503. Temporary DB/network failure does not clear a valid cookie. The frontend offers retry and retains the current user during transient failure; a protected-request 401 removes stale private UI. Failed logout does not pretend the server session has been revoked.

## Endpoints and abuse protection

- `GET /api/auth/csrf`: anonymous/current CSRF bootstrap.
- `POST /api/auth/login` and `/register`: CSRF-protected rotating sign-in. Public teacher signup is denied; the institution must provision authorized teachers until the named invitation issuer/workflow exists.
- `GET /api/auth/profile`: current durable session and current user.
- `POST /api/auth/logout`: revoke current session and clear its cookie.
- `POST /api/auth/logout-all`: revoke all current user sessions, including this one.
- `GET /api/auth/sessions?page=1&limit=20`: bounded own-session list with public IDs only.
- `DELETE /api/auth/sessions/:publicId`: revoke only an owned session; foreign IDs return 404. Current-session revocation clears its cookie.

Login/registration attempts use atomic Mongo counters, keyed by a hash of operation/account/client-IP/fifteen-minute bucket. More than ten attempts in the bucket returns 429 and Retry-After. This is shared across replicas, without a blanket campus-IP quota. It is not complete distributed credential-stuffing, account-recovery, CSRF-bootstrap or bot protection; broader edge/admission/capacity work remains open. Counters expire by TTL and contain no raw email/IP. A limiter storage failure fails closed with 503. Wrong credentials and disabled accounts get generic responses. Bcrypt passwords remain compatible; inputs beyond 72 UTF-8 bytes are rejected instead of silently truncated. Password-policy/breached-password improvements and provider-backed verification/recovery/MFA remain separate work.

## Migration, deployment and rollback

1. Keep synthetic data until institutional/privacy approval. Back up the selected DB and pause writes for the reviewed explicit index migration.
2. Run `npm run migrate:indexes` to preview; resolve findings, then deliberately run `npm run migrate:indexes -- --apply`. It now includes session public-ID/owner/expiry and auth-counter TTL indexes. Old users' missing sessionVersion behaves as zero; no password/hash rewrite is required. No live migration has been performed by the agent.
3. Build/deploy frontend and API as a coordinated same-origin release with APP_ORIGIN/proxy/cookie settings above. Require re-login. Check health/readiness, real browser HTTPS cookie flags, cross-origin denial, CSRF, two replicas, logout/current/all revocation and outage behaviour on the selected topology.
4. Keep durable revocation and CSRF on rollback. Pause authentication/unsafe traffic if needed; roll back only to a session-capable build. Do not restore seven-day bearer/JWT acceptance or localStorage credentials. Removing sessions/TTL is not an authorization rollback.

Runtime database privileges should allow the necessary session/counter operations and deny audit update/delete. Session/counter retention, public student identity/enrollment verification, teacher invitation issuer, institution notices, under-18 handling and external hosting/permission evidence remain rollout gates; code checks do not settle them.
