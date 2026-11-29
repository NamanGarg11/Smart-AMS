# M1 API response budgets and late-operation fences

Date: 2026-11-29. This bounded slice adds HTTP response budgets and guards later application database dispatch. It does not complete capacity, edge protection or release acceptance.

## Delivered

API requests receive an eight-second response budget after readiness admission and before CSRF or body parsing. `API_REQUEST_TIMEOUT_MS` can shorten it to an integer between 100 and 8000 milliseconds; invalid or disabled/unbounded values fail startup. Liveness/readiness and non-API routes retain their existing transport/shutdown behavior.

Expiry produces no-store 504 with `REQUEST_TIMEOUT`, a request ID and guidance to check the result before retrying. It removes pending Set-Cookie headers and closes the timed-out connection. A controller that resumes later cannot send a second JSON response. Completed/disconnected responses close the request state and clear the timer; terminal error handling avoids writes to finished responses.

Node's [AsyncLocalStorage](https://nodejs.org/api/async_context.html) carries a monotonic deadline and closed/expired state through the current request's asynchronous work. Every application model imports the configured Mongoose singleton before compilation. Its plugin checks the request before document save, insertMany/bulkWrite, find/count/distinct/update/delete/replace query middleware and aggregation. Registration's password hash precedes the save guard, so a hash that finishes after expiry cannot dispatch the insert. Transaction orchestration also checks the HTTP request before a new attempt or commit; native abort/session cleanup remains available after expiry.

[Mongoose's middleware guidance](https://mongoosejs.com/docs/8.x/docs/middleware.html) requires registration before model compilation. The new configured module enforces that order for current application models rather than relying on whichever file happens to import models first. Maintenance and fixture work outside an HTTP context retain their database-stage limits without inheriting an HTTP timeout.

## Verification

Initial controlled-delay API regressions showed a delayed handler returning 201, a disconnected handler creating a lecture, delayed registration creating an account/rotating the caller session and a late correction committing successfully. Invalid budget settings were accepted. Those cases failed before implementation and passed after it. The first correction fixture used the wrong method/path and the registration fixture shared its teacher cookie with a later test; both fixture errors were fixed, and the correction's isolated baseline then reproduced 200 rather than the expected 504.

A separate query/aggregation test monitors actual MongoDB commands after a delayed detail lookup. Removing only query/aggregate guards reproduces late reads, while the intact guard prevents them. The incomplete-body test verifies 504 without reaching a mutation. A concurrent profile request succeeds independently of another request's deadline. Tests check no timeout cookie, safe response headers/body, zero late account/lecture inserts and atomic rollback of attendance plus audit after callback expiry.

The existing process test expected an unfinished API upload to reach the thirty-second shutdown deadline. With the API timer it instead returns 504 and exits cleanly during drain, so the suite now verifies that behavior and separately retains the forced non-API-upload shutdown check. This expected behavior change was reproduced before updating the assertion.

Final local checks on Node 22.23.5/npm 12.2.3: **150 backend tests, 11 frontend unit tests and all 55 Chromium checks passed**, with no failures, cancellations or skips. The browser suite includes real same-origin session integration; process checks cover both API-budget graceful drain and forced non-API drain. Local Markdown links, staged-content/ignored-file checks and whitespace checks passed. Independent review found no actionable code issues and its documentation clarification about driver-stage dispatch was incorporated. Dependencies and frontend source/configuration did not change, so the previously passing audits/type/lint/build checks were not repeated. Hosted CI and the production topology were not run.

## Limits and follow-up

JavaScript timers and guards are cooperative, not preemptive. A blocked/suspended event loop can delay the response timer. A database operation already admitted by a guard can still wait for driver selection/pool stages and dispatch its wire command after expiry. An existing operation, network send or transaction commit may complete after timeout or disconnect. The fence prevents new application operations; the existing per-stage limits still apply to work already admitted. No unsafe socket abort/combined-timeout option or arbitrary database kill operation was introduced. A 504 never proves rollback. Read current state before explicit retry; retain natural-key attendance recovery, expected-revision correction conflicts and durable session authority.

Current application model paths are guarded, but raw driver/collection calls, deliberately disabled middleware and future models that bypass the configured import are outside that fence. New HTTP database paths must preserve the configured model/middleware contract or explicitly check the request budget. An arbitrary callback can still perform non-database work after expiry; the guard prevents its subsequent model/commit dispatch rather than terminating JavaScript execution.

No schema/index changes, new dependencies, hosting purchase, live migration, real data or deployment were involved. Selected-topology proxy timeout ordering, HTTPS, real devices, capacity/recovery and broader anonymous/edge protection remain open. Roll back request middleware, configured model imports and transaction checks together while retaining existing stage caps, retry bounds, shared quotas and authorization policies; update the upload/drain expectations consistently.
