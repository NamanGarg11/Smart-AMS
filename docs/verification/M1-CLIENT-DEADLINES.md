# M1 client request and CSRF deadlines

Date: 2026-11-29. This bounded frontend transport slice closes the previously recorded unbounded CSRF preparation wait. Server/DB execution deadlines, shared broader abuse limits and full M1/release acceptance remain open.

## Delivered

The private same-origin API client uses a 10-second maximum request budget, with shorter explicit budgets retained. Zero/nonfinite/longer overrides cannot disable the cap. For unsafe requests the budget includes waiting for CSRF bootstrap; only the remaining time is passed to the HTTP adapter after preparation. A monotonic clock accounts for preparation time.

Each waiting caller has its own cancellation/deadline fence. Timed-out or cancelled callers never dispatch their mutation when the shared bootstrap later resolves. Already-cancelled calls do not start a bootstrap. Cancelling one caller leaves the existing single-flight bootstrap available to other callers; the bootstrap's own GET has the bounded HTTP timeout. Wait timers/listeners are removed on settlement.

Session-generation fencing, exact-Origin/CSRF policy and explicit-retry mutation behavior remain unchanged. Timeouts/network failures do not clear cookies or imply logout. A bootstrap timeout reports that session verification timed out; a dispatched HTTP timeout asks the user to check the result before retrying. No uncertain mutation is automatically replayed.

## Verification

Four controlled-adapter regressions failed before implementation: a stalled bootstrap left the mutation waiting, cancellation could not release one waiter promptly, default timeout was zero, and already-aborted calls still started bootstrap. All passed after the transport change. The tests also confirm that a delayed bootstrap cannot send a timed-out mutation, another waiter still succeeds from a single bootstrap, and dispatch receives a reduced timeout after preparation.

The Chromium fixture holds CSRF bootstrap, advances the client clock beyond its budget, checks visible login recovery with zero login POSTs, releases the held route, and requires an explicit successful retry. Its first attempts exposed two fixture issues: the Sign In button selector had the wrong case, and waiting for a success response from a bootstrap that had already reached its own timeout could never finish. Neither was counted as a reproduced product defect; the controlled-adapter failures above provide the initial regression evidence. The corrected focused browser case passed. Independent review found no actionable race, cleanup or session-generation issue.

Final local frontend checks on Node 22.23.5/npm 12.2.3: **11 unit tests and 55 Chromium checks passed**, including the real Next → Express → disposable MongoDB session integration. Typecheck and production build passed; lint retained 9 warnings and no errors. Local documentation links (195 references) and `git diff --check` passed. The unchanged backend had passed 122 tests in the immediately preceding student-read slice; it was not rerun for this frontend-only adapter change. Hosted CI remains unexecuted.

## Limits and rollback

These are client transport budgets, not server execution or transaction cancellation guarantees. A request that reached the server may still commit after a client disconnect/timeout; natural-key replay, expected-revision correction conflicts and durable session authorization remain authoritative. A suspended/busy browser is not a hard real-time executor. A caller's cancellation does not cancel the shared bootstrap for other callers; that request ends on its own settlement/HTTP deadline.

No backend code, signing policy, schemas, indexes or dependencies changed. No live database, deployment or real student data was used. Roll back this adapter slice together; retain explicit retries, cookie/CSRF and generation fencing. [Execution details](../EXECUTION.md) retain the uncompleted server deadline and release requirements.
