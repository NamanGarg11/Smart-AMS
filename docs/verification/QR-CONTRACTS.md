# Teacher QR transport contract verification

Date: 2026-12-01. Measured bounded ADR-003/Phase 8 slice; complete Phase 8
acceptance remains open. HTTP checks use
synthetic accounts and an owned MongoDB 8.2.6 memory replica set.

## Scope

The canonical `docs/api/openapi.yaml` now adds four existing operations:

| Method | Path | Operation ID |
| --- | --- | --- |
| POST | `/api/lectures/{id}/start-qr` | `startQRSession` |
| POST | `/api/qr/refresh/{sessionId}` | `refreshQRToken` |
| GET | `/api/qr/status/{sessionId}` | `getQRStatus` |
| POST | `/api/qr/stop/{sessionId}` | `stopQR` |

This records current wire behavior. Runtime controllers, models, middleware,
token/scan policy, quotas, transaction budgets and dependencies are unchanged.
Every operation requires an authenticated teacher environment cookie; none has
an anonymous security alternative. Unsafe methods require trusted Origin,
non-cross-site fetch and cookie-bound CSRF before parsing or authentication.
Supplied bodies still pass through the existing parser even though these
operations consume no body. UUID syntax validation accepts either case and no
specific version, but string lookup preserves supplied case. ObjectId validation
accepts either hex case and Mongoose casts both to the same ObjectId.

Closed schemas distinguish authorized active display data from terminal live-row
or retained-evidence status. Active token, qrData and PNG data URL fields are
intentionally available to the owning teacher; private signing keys, database
session fields, authentication credentials and frozen rosters are excluded.
HMAC tokens use lowercase 64-hex strings; existing legacy UUID payload compatibility
is documented without introducing a token policy. Status includes only the
populated lecture `_id`, `teacherId`, `lectureName`, `class` and `section`.
Terminal status has no image, qrData, token or currentToken. Undefined startTime, terminal endTime
and stoppedAt are omitted; explicit null on legacy evidence is retained. Expiry
does not add stoppedAt. An expired active status GET may stop transactionally.
Missing populated lecture gives 404; another teacher's session gives 403.

Start records distinct new/reused messages and flags, 60000 ms duration and
6000 ms refresh interval. Ended refresh gives 400. Repeated Stop succeeds with
no data property, including after live QR payload cleanup. Refresh/status share
the QR quota of 60/account/minute; start/Stop share write quota of 60. Stop is
not exempt. Readiness/counter failures set Retry-After: 1, as does refresh's
temporary controller fallback. Authority/configuration and transaction failures
do not set that header. CORS denial has only a header request ID and precedes
API privacy headers. Controller fallbacks, transaction busy/uncertain/timeout
and global 504 envelopes retain their existing distinctions.

`packages/contracts/src/api.d.ts` is generated with the existing tool. The four
Axios methods use canonical operation response aliases. `QRDisplayData` is a
partial generated projection so UI state can clear a stale image. The unused
handwritten QRSession interface is removed. Cancellation, retry, Stop and stale
image behavior and defensive guards remain unchanged. Compile-only fixtures
check canonical method responses, active/terminal narrowing, nullable/optional
evidence timing and the UI projection. No assertion casts hide wire mismatches.

## Implementation evidence

The initial real-HTTP RED run failed all nine initial cases specifically on
undocumented QR operations/statuses, including `startQRSession: undocumented HTTP
200`. After adding canonical operations, the first GREEN passed 9/9. Two further
HTTP cases cover authority failure and the global QR response deadline. The final
focused selection passed **46/46**, with no failures/skips, in 36.156 seconds:
11 QR HTTP cases, two QR metadata cases, plus existing QR lifecycle, request-limit,
request-budget and transaction checks.

The HTTP cases validate actual returned new/reused, active, expired, stopped and
evidence-only JSON; nullable/omitted legacy evidence timing; existing UUID display;
strict rejection of added private fields; the frozen roster remaining private;
authentication/role/ownership/IDs/gone lecture; CSRF before parsing, body bounds
and CORS; quotas/readiness/counter; configuration/controller/authority failure;
real busy/uncertain Stop outcomes; and a matching global 504 request ID. Metadata
checks lock cookie alternatives and unsafe header/path parameter declarations.

Fault cleanup uses an independent MongoDB admin client, disables its owned
failpoint, kills only the captured synthetic transaction lsid, removes the command
listener and reconnects the owned fixture URI after an uncertain commit. This
tests bounded fault envelopes, not immediate production failover recovery. Dates
are JSON strings described as ISO date/time; existing development Ajv validates
closed shapes without adding a date-format plugin or runtime validator.

Commands run from the repository root:

```sh
npm run contract:generate
npm run contract:check
npm run typecheck
npm run lint
npm run test:web
node --test --test-concurrency=1 \
  apps/api/tests/qr-contract.test.js \
  apps/api/tests/qr-contract-metadata.test.js \
  apps/api/tests/qr-lifecycle.test.js \
  apps/api/tests/request-limits.test.js \
  apps/api/tests/request-budget.test.js \
  apps/api/tests/transactions.test.js
git diff --check
```

Generation/schema compilation/drift checks passed. Root typecheck, zero-warning strict
lint and web unit checks passed (14/14 in 1.304 seconds). A reviewer identified
legacy evidence with optional/null expiresAt: a focused HTTP RED failed on required
terminal endTime, then the terminal-only schema and generated UI timing projection
were corrected. Active/start/refresh endTime remains required. After that review
fix, generation, schema/drift check and root API/web typecheck passed again. The
focused evidence GREEN passed **1/1**, with no failures/skips, in **4.090 seconds**:

```sh
node --test --test-name-pattern='expired status' apps/api/tests/qr-contract.test.js
```

Its RED log is `/tmp/sih-qr-contract-evidence-red.log`; the passing final log is
`/tmp/sih-qr-contract-evidence-green.log`. This final evidence selection is separate
from the earlier 46/46 run. A transient YAML header-compaction error was caught by
contract:check and corrected before that passing focused run. No runtime source
was changed to accommodate the contract. Both independent reviews cleared the
final fixes. Independent root `npm test` passed the complete API suite **257/257**
and web units **14/14**, with no failures or skips. Independent contract check,
root API/web typecheck and zero-warning strict lint also passed. A deep comparison
confirmed all nine prior paths and 63 prior components unchanged, with exactly
four added QR paths. A fresh configured-origin production build passed, followed
by the complete production Chromium suite **80/80** in **50.7 seconds**, with no
failures or skips. No hosted CI result for the current uncommitted slice is claimed.

Private local evidence logs use `/tmp/sih-qr-contract-`: `red.log`, `green.log`,
`focused.log`, `generate.log`, `check.log`, `typecheck.log`, `lint.log` and
`web-tests.log`, plus `evidence-red.log` and `evidence-green.log`. These ephemeral
mode-0600 logs are not committed artifacts and contain test/check output, not QR
payloads, keys or student rows.

Independent logs are under `/tmp/sih-qr-contract-independent-20261201/`:
`unit-tests.log`, `contract-check.log`, `typecheck.log` and `lint.log` record the
passing checks; `build.log` and `browser.log` record the passing fresh production
checks. These are ephemeral local evidence, not committed artifacts.

The independent build and complete browser suite used these root commands:

```sh
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu npm run build

API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu \
PLAYWRIGHT_SERVER_MODE=production npm run test:browser
```

The origin is synthetic; these local checks do not publish or contact that host.
Final independent integrity verification confirmed all 244 frozen source files
unchanged (the 248-file manifest excludes four subsequent documentation updates).
The frozen-source manifest SHA-256 is
`31b19c992871895ef84d858a365ffac01bb7ab129b06bac3937e4eb55f8231dd`.
`/tmp/sih-qr-contract-independent-20261201/final-integrity-cleanup.log` records
the final checks: ports 3100/3101 are clear, owned MongoDB/API/Next/killer processes
have exited and the browser database directory is removed. Unrelated listeners
were retained; no process kills were needed. The independent evidence directory
is mode 0700 and all its files are mode 0600.

## Remaining limits

No full Phase 8 claim, hosted CI, real transaction
deadline HTTP case, every driver fault, failover recovery, institutional capacity,
real-data migration/import or deployment is claimed. Remaining lecture CRUD,
attendance/scanner, report and override transport contracts are outside this
four-operation slice. Existing runtime validation remains authoritative.
