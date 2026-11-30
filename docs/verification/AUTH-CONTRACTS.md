# Authentication transport contract verification

Date: 2026-11-30. Bounded ADR-003 slice; the complete API migration and roadmap
milestones remain open. All HTTP checks use synthetic accounts and an owned local
MongoDB memory replica set, not institution data or a deployed database.

## Scope

The canonical `docs/api/openapi.yaml` now covers these eight existing operations
alongside the existing attendance planner:

| Method | Path | Operation ID |
| --- | --- | --- |
| GET | `/api/auth/csrf` | `getAuthCsrf` |
| POST | `/api/auth/register` | `registerUser` |
| POST | `/api/auth/login` | `loginUser` |
| GET | `/api/auth/profile` | `getUserProfile` |
| POST | `/api/auth/logout` | `logoutUser` |
| POST | `/api/auth/logout-all` | `logoutAll` |
| GET | `/api/auth/sessions` | `listAuthSessions` |
| DELETE | `/api/auth/sessions/{sessionId}` | `revokeAuthSession` |

This records current behavior. Runtime API handlers, session authority, CSRF,
quotas, parsing, transaction budgets and admission middleware are unchanged.
Public user/session objects are closed schemas: they exclude passwords, session
hashes, credential tags, durable epochs and private evidence. User images are
`string | null`. Student cohort fields can be omitted for legacy records; teacher
objects omit them. Revocation distinguishes another session (no CSRF field) from
the current session (`csrfToken: null`).

Production and development cookie names are alternatives for the configured
environment. Anonymous CSRF bootstrap is explicitly allowed; all unsafe requests
require the context cookie, exact trusted Origin and cookie-bound CSRF token
before body parsing/authentication. Only bootstrap permits an absent context cookie;
login/registration accept an anonymous context, while protected operations require
authentication. Bootstrap reuses a valid token without touching the idle cookie;
authenticated protected reads may refresh it after five minutes. Cookie rotation,
refresh, clear attributes,
quota exemptions and distinct coded/uncoded errors are documented. CORS denial
has an `X-Request-ID` header, no body requestId, and precedes API privacy headers.

Request schemas preserve teacher-role validation followed by registration policy
403, ignored unknown body keys, JSON/URL-encoded bodies and raw whitespace accepted
by trimmed fields. Unicode length rules, the password's 72 UTF-8-byte ceiling,
full email normalization/model validation and valid calendar/range checks remain
server-enforced constraints; JSON Schema is not a replacement runtime validator.
Session listing documents all shared report-filter validation, including fields
that currently do not filter sessions. UUID validation remains case-insensitive
without a version restriction; storage lookup preserves supplied case.

Generated `packages/contracts/src/api.d.ts` is the only transport type source.
Web `User`, registration/login inputs and public session aliases use it; Axios
auth request/response types remove the AuthContext user assertion. Registration
form union narrowing and session response narrowing preserve existing UI behavior.
Compile-only fixtures check nullable images, teacher/student narrowing, legacy
cohort omission and canonical Axios response/input aliases.

`apps/api/scripts/planner-contract.js` remains development/test-only. It validates
all local references, validates/compiles every component and wire schema, exposes
operation request/response validators and retains `plannerResponses` for existing
consumers. Shared response components reuse the existing security/error/header
components. No dependency, runtime loader, framework or runtime validator was added.

## Evidence

The initial real-HTTP red test failed with `getAuthCsrf: undocumented HTTP 200`
before adding the canonical auth operations and generalized validators. A prior
run exposed fixture isolation after an injected uncertain commit: MongoDB error 91
invalidated the application topology, and the next fixture hook failed. The final
fixture disables the owned failpoint through an independent client, kills only
its captured synthetic transaction lsid, removes its command listener and
reconnects the same owned Mongoose fixture URI. This cleanup does not demonstrate
immediate production failover recovery.

The auth contract suite checks real bootstrap/registration/login/profile/session
HTTP output, student and teacher DTOs, nullable images and legacy cohort omission,
strict rejection of accidental private fields, padding and URL-encoded requests,
registration teacher policy/duplicates/validation, pagination and unused-filter
validation, other/current/foreign/repeated revocation, logout/logout-all, missing
and revoked authentication, CSRF-before-parser ordering, cross-site/CORS denial,
both 429 envelopes with Retry-After, shared-counter/readiness/authority/controller
503 behavior, real transaction busy/uncertain responses and a real global budget
504 with a matching request ID.

Independent review found an incorrect empty security alternative on the seven
non-bootstrap auth operations. This was a documentation-construction error caused
by sharing a mutable security array; it did not alter runtime authorization. The
final source retains the anonymous alternative only for CSRF bootstrap and keeps
production/development cookie alternatives on every operation. A standalone
metadata regression first failed on the registration operation, then passed after
the correction; a second assertion compares documented cookie names and location
with actual production/development session configuration. Scheme descriptions
clarify where anonymous contexts are accepted. A separate documentation finding
removed the bootstrap idle-cookie refresh claim while preserving the protected
read description. Both independent reviewers cleared the final fixes.

Commands run from the repository root:

```sh
npm run contract:generate
npm run contract:check
npm run typecheck
npm run lint
npm run test:web
git diff --check
node --test --test-concurrency=1 \
  apps/api/tests/auth-contract.test.js \
  apps/api/tests/browser-sessions.test.js \
  apps/api/tests/request-limits.test.js \
  apps/api/tests/request-budget.test.js \
  apps/api/tests/planner-contract.test.js \
  apps/api/tests/planner.test.js \
  apps/api/tests/validation.test.js
```

Generation/check, root API/web typecheck, strict lint and whitespace checks passed.
Web unit checks passed **14/14**. The implementation serial focused API set
passed **72/72**, including all **13 auth contract cases**. Independent verification
passed the complete API suite **240/240** in 52.130 seconds before the final
security-metadata/documentation fixes and two metadata assertions were added.
On final source, the independent auth HTTP plus metadata selection passed
**15/15**, with no failures/skips, in 12.858 seconds. Independent web checks passed
**14/14** in 1.279 seconds, and final contract/schema drift plus root API/web
typechecks, zero-warning strict lint and a production build passed. The full
production Chromium suite passed **80/80** in 50.0 seconds with the configured
synthetic origin, including real cookie integration. Browser output contained only
color-environment warnings (`NO_COLOR`/`FORCE_COLOR`); no checks failed or skipped.
Both independent reviews are clear. This does not claim a post-metadata full API
run or full Phase 8 acceptance.

Local run logs: `/tmp/auth-contract-red.log`, `/tmp/auth-contract-metadata-red.log`,
`/tmp/auth-contract-focused.log`,
`/tmp/auth-contract-generate.log`, `/tmp/auth-contract-check.log`,
`/tmp/auth-contract-typecheck.log`, `/tmp/auth-contract-lint.log` and
`/tmp/auth-contract-web-tests.log`. Logs are ephemeral local evidence, not committed
artifacts. Independent verification logs are under
`/tmp/auth-contract-independent-20261130/`: `api.log` records pre-metadata full
240/240, `auth-final.log` records final 15/15, and `web.log`, `contract.log`,
`typecheck.log`, `lint.log`, `build.log` and `browser.log` record the other passing
checks. The directory is mode 0700 and its log files 0600. Verification confirmed
ports 3100/3101 free and no owned processes left running.

Independent API checks used these root commands, with the complete suite run
before the final metadata correction and the selection run after it:

```sh
npm run test:api
node --test --test-concurrency=1 \
  apps/api/tests/auth-contract.test.js \
  apps/api/tests/auth-contract-metadata.test.js
```

The independent production build used:

```sh
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu npm run build
```

The passing full production browser command used the same build-time settings:

```sh
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu \
PLAYWRIGHT_SERVER_MODE=production npm run test:browser
```

The origin is synthetic and does not publish a site or contact that host. No
hosted CI result for the current auth slice is claimed by this local evidence.

## Remaining limits

Lecture/report/override/QR operations remain outside the canonical OpenAPI/types
contract. Existing backend validation and transaction tests remain authoritative
for server rules that JSON Schema cannot fully encode. The HTTP fault cases cover
busy/uncertain transactions and the global timeout envelope; they do not claim a
separate real-HTTP transaction-deadline timeout, every driver failure, immediate
failover recovery or institutional capacity acceptance. No real database
migration, rollout, production environment change or institution-data import was
performed. Phase 8 acceptance and external rollout approvals remain open.
