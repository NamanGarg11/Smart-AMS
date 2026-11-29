# M1 database wait and execution bounds

Date: 2026-11-29. This bounded slice adds database-stage limits and updates the Mongoose MongoDB driver. Total handler/transaction deadlines, broader shared abuse protection and full M1/release acceptance remain open.

## Delivered

The application's connection helper enforces five-second server-selection and connection-establishment limits, a one-second connection-pool checkout limit and five-second socket inactivity limit. Query buffering and automatic index creation stay disabled. The helper accepts an explicit URI for owned synthetic fixtures; production still uses `MONGODB_URI`.

The default Mongoose connection supplies `maxTimeMS=3000` to supported query and aggregation commands. All six application transaction call sites supply `maxCommitTimeMS=3000`: registration, login, logout-all, teacher corrections, QR start and QR Stop/expiry. No new response timer, application mutation replay, transaction orchestration, schema/index migration or infrastructure was introduced.

The API fixture helper and real-browser fixture use the same connection helper. The existing simulated-disconnect session test restores that configuration after its check. Application database credentials are never read by these disposable fixtures.

## Driver safety and configuration

[MongoDB's version 6 timeout guidance](https://www.mongodb.com/docs/drivers/node/v6.x/connect/connection-options/csot/) warns that combined `timeoutMS` settings on driver versions 6.11–6.21 can desynchronize connection pools. The [6.22 release notes](https://www.mongodb.com/docs/drivers/node/v6.x/reference/release-notes/) identify the security fix and deprecate those combined-timeout options. The Mongoose dependency is scoped to MongoDB **6.22.0** through an npm override and the application lockfile; no other locked package version changed. Mongoose itself remains 8.24.11 and the disposable-server dependency retains its separate driver.

Startup rejects `timeoutMS` and `timeoutMode` URI keys case-insensitively, including disabled/zero values, with a configuration-only message that never echoes the URI. Operators must remove those obsolete options before deployment. The application uses per-stage options instead. Revisit the scoped override when a compatible Mongoose release includes the fixed driver directly, retaining regression verification.

## Verification

Five initial database regressions failed against the previous implementation: ordinary reads/aggregations lacked a server execution limit, an expensive read completed, excess pool work waited, a stalled socket eventually completed and combined-timeout URI settings were accepted. The QR lifecycle regression separately observed commit commands without a server execution cap. All six passed after implementation.

The first fixture attempt appended a second `?` to the replica-set URI and failed to connect; that setup failure was corrected and was not counted as product regression evidence. The tests then used the replica URI's existing query string correctly.

The owned disposable MongoDB replica set enables test commands only for its failpoints. Tests monitor actual `find`, `aggregate` and QR commit commands, run a synthetic slow read that MongoDB terminates with code 50, hold a single-connection pool to verify excess work fails while admitted work completes, and stall a database response to observe a network timeout and subsequent recovery. The read/aggregation test proves the limits reach the server rather than merely checking a configuration object.

An additional HTTP case retains a synthetic anonymous CSRF-session cookie through a stalled lookup: the API returns a safe 503, emits no replacement cookie or sensitive error details, then recovers with the same CSRF token. Disabling only socket limits still produced a safe failure through the query limit; the regression knockout therefore removes both query and socket limits to reproduce the previous behavior.

Final local checks on Node 22.23.5/npm 12.2.3:

| Check | Result |
| --- | --- |
| API clean install, `npm ci` | Passed from the updated lockfile |
| `npm test` from the repository root | 129 backend tests and 11 frontend unit tests passed, with no failures, cancellations or skips |
| `npm run test:browser` | All 55 Chromium checks passed, including real Next → Express → disposable MongoDB session integration using the application connection helper |
| Backend `npm audit --json` | Zero vulnerabilities |
| Driver tree and lockfile comparison | Mongoose uses MongoDB 6.22.0; that is the only changed locked package version |
| Local Markdown links | 206 checked, no broken targets |
| Staged content and whitespace | No disallowed paths, tracked ignored files or credential-pattern matches; `git diff --check` passed |
| Independent read-only review | No actionable findings |

Frontend source/configuration did not change, so type/lint/production-build checks were not repeated for this backend slice; their immediately preceding results are in [repository organization verification](REPO-STRUCTURE.md). Hosted CI, production topology and live-data checks were not run.

## Limits and rollback

These numbers are initial guardrails, not measured capacity or an eight-second end-to-end SLA. Selection, checkout, execution and repeated calls are separate stages. Socket limits measure inactivity; they are not absolute wall-clock execution limits. Mongoose's default does not cover document `save/create`, every update/delete operation, raw collection commands or cursor lifetime; those operations still use the connection's transport-stage limits. Explicit command options can override the Mongoose query default and must be reviewed in future slices.

`maxCommitTimeMS` caps commit-command server execution, not an entire callback, transaction or retry sequence. The driver can still use its existing 120-second transaction retry window, and application work such as password hashing is outside database query execution. No full handler deadline or hard cancellation guarantee is claimed. A database/network timeout does not prove a write was rolled back; natural-key attendance recovery, expected-revision corrections and durable session authorization remain authoritative.

No live database, real student data, deployment or migration was used. Before rollout, validate these initial limits against the agreed class-start/capacity matrix and selected topology. To roll back stage limits, revert the connection and commit-command changes consistently while preserving the patched driver, rejected deprecated options, authorization, idempotency and explicit audited migrations. Do not re-enable combined-timeout options on the vulnerable driver.
