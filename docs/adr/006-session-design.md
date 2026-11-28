# ADR-006: choose the smallest session design for actual clients

Status: Browser-only opaque sessions + CSRF, revocation and frontend cutover implemented ([verification](../verification/M3-SESSIONS.md), [rollout](../AUTH-CUTOVER.md)); wider M3/release gates remain open.

Accountable owner: Project owner Naman Garg; security/backend lead remains unassigned.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

| Client scope | Recommended design | Scope status |
| --- | --- | --- |
| Browser-only launch | Random opaque server-side session in an HttpOnly cookie, CSRF on every unsafe request, durable MongoDB revocation. | Selected for the browser-only launch. |
| Native mobile or third-party API clients | Short-lived access JWT plus rotating opaque refresh tokens, strict replay-family handling and documented client storage/transport. | Not selected for launch. Revisit only if external-client requirements change. |

For opaque sessions: use at least 256 bits of random entropy and store only a hash in MongoDB, bound to user, created time, idle/absolute expiry and revocation metadata. Implemented policy is seven-day idle and 30-day absolute lifetime; policy changes require reviewed configuration/code changes. A host-only `__Host-session` cookie uses `HttpOnly`, `Secure`, `Path=/`, `SameSite=Lax` under a same-origin HTTPS `/api` proxy; split-site hosting requires a separate cookie/CORS/browser review. Rotate IDs at login, privilege transition and re-authentication, not on every request. Coarsen last-seen updates with conditional bounded writes to avoid unnecessary per-request session writes.

Every request loads current session/user authorization from durable state; no JWT parsing or refresh-token family is needed. Logout/current-session revoke, logout-all, account disablement and changed privileges affect subsequent requests across replicas. Expiry is enforced in queries, never by TTL cleanup alone. Bootstrap/profile resolves the session after reload. Distinguish 401 (invalid auth), 403 (forbidden) and 503 (authority unavailable); do not destroy a valid cookie on temporary DB/network failure. Protect **all unsafe routes**, including attendance, overrides and imports, using a vetted session-bound CSRF design plus Origin checks. Cookie responses/private data are no-store. See [OWASP sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF controls](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

If JWT is selected, keep proposed ten-minute access tokens in browser memory, opaque refresh cookies/hash-only durable records, atomic one-time rotation, consumed-token replay revocation, idle/absolute limits and safe key/claim validation. Document cross-tab single-flight coordination, ambiguous lost-response re-login and non-replay of uncertain mutations. Check durable user/session state if immediate revocation is required; admit that this removes the stateless-request advantage. Pin algorithms, issuer, audience and token type using [JWT BCP](https://www.rfc-editor.org/rfc/rfc8725.html), and apply [refresh replay protection](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14). Only this option adds `/auth/refresh` and access/refresh DTOs.

Both choices retire the existing seven-day localStorage JWT verifier in a coordinated cutover, require re-login, preserve password hashes and never roll back to non-revocable old credentials. Passwords need a documented passphrase policy, common/breached-password defenses and byte limits; do not silently truncate at bcrypt's 72-byte boundary. Evaluate Argon2id only with a versioned hash migration and measured cost. Email verification/recovery/MFA require separate provider and workflow decisions; they are not implicitly implemented by session management. Shared login limits must handle campus NAT fairly.

Authorization matrix:

| Action | Student | Teacher | Anonymous |
| --- | --- | --- | --- |
| Profile/session view/revoke/logout | Self only | Self only | Public CSRF/login flow only; logout may use a valid existing session |
| Lecture list/detail | Eligible cohort | Own lectures | Denied |
| Lecture write; start/display/stop QR | Denied | Owner plus valid lifecycle | Denied |
| Mark QR attendance | Self plus eligible cohort/current session | Denied | Denied |
| History | Self | Own-lecture scope enforced | Denied |
| Roster/report/manual override/audit | Denied except own corrected-result view | Own lecture/cohort; audit rights enforced | Denied |
| Live QR/token retrieval | Denied (Q4 approved 2026-11-28) | Owner | Denied |
| AI tools/exports/import | Explicit own/owner scope and enabled feature only | Explicit owner scope and enabled feature only | Denied |

Enforce permissions on the backend on every tool/route, with server-derived actor/owner/cohort and final write predicates. CSRF and CORS do not grant ownership. Choose consistent foreign-resource 403/404 behavior and test ID enumeration and forged fields. No administrator/department privilege is inferred from UI visibility or a model prompt.
