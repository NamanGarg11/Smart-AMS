# Authentication and lecture service extraction

Date: 2026-12-07. Bounded ADR-002/Phase 8 extraction from `3fda013`. This slice does not complete Phase 8. Verification uses synthetic accounts and owned disposable MongoDB replicas only.

`authService.js` owns student registration, credential verification and session creation, logout, logout-all, account session listing and revocation. `lectureService.js` owns lecture creation, teacher/student listing, authorized detail, guarded update, retained deletion and QR start/display. Service arguments and results are plain values and records; neither service receives an Express request or response. Existing models, bounded transactions, lecture count/query helpers, pure lecture validation functions and QR lifecycle/display helpers are reused. No generic repository, dependency injection layer, schema, dependency or wire contract was added.

Controllers retain HTTP statuses/envelopes, cookies, CSRF bootstrap/profile projection, logging and transaction/duplicate error mapping. The existing `limitAuthAttempt(req, ...)` remains in the authentication controller because its admission key includes the transport-derived IP. Only the service’s branded `LECTURE_REJECTED` errors are adapted as expected lecture rejections; arbitrary status-bearing storage failures keep their original generic responses and request-ID shapes. The shared student-registration policy still rejects teacher registration before that limiter; the service also enforces the same policy for direct callers. No synthetic request adapters were introduced.

Authentication preserves bcrypt's dummy-hash comparison, inactive/wrong-credential response, transactional credential recheck, `lastLoginAt` serialization with logout-all, session epoch pinning, previous-session rotation, self-scoped public session projection and revocation. Lecture queries keep their filter/sort/projection, India-day identity lookup and unique-index behavior; updates retain validation order, exact compare-and-set predicates and collation; deletion preserves history and reserved identity. QR start continues through the existing transaction with frozen roster, session/evidence writes and reuse behavior.

## Verification

Commands run from `apps/api`. Native MongoDB/HTTP checks required execution outside the restricted sandbox to bind owned local listeners. Logs remain private under `/tmp`.

| Check | Result |
| --- | --- |
| Pre-edit focused HTTP/contract/identity/session/lifecycle baseline | 82/82 passed, 7 suites, exit 0; 93.649 s |
| New direct service RED | 12 expected failures for unavailable service exports, exit 1; 2.584 s |
| Final direct service behavior checks | 10/10 passed, 2 suites, exit 0; 5.549 s |
| Post-extraction HTTP/contract/identity/session/lifecycle selection | 96/96 passed, 8 suites, exit 0; 105.633 s |
| Storage-error mapping RED | Expected HTTP 422 versus required generic 500, exit 1; 3.528 s |
| Final direct + storage-error HTTP + lecture/QR regression after review fix | 66/66 passed, 8 suites, exit 0; 38.871 s |
| `git diff --check` | Passed |

The final direct suite omits the two temporary export-availability assertions used to make the RED failure explicit. Its ten behavior tests import service modules directly, without importing the app or starting HTTP. They cover account registration uniqueness and policy, password hashing/session rotation, account/session allocation rollback on real MongoDB validation failure, inactive/missing/wrong-password login, login transaction rollback, scoped listing/revocation/logout epochs, lecture ownership and frozen student eligibility, reserved soft-delete identity, concurrent natural-key uniqueness and failed conflicting update, time/active/completed guards, QR reuse and roster-safe read projections, and real evidence-validation failure rolling back lecture activation/frozen roster/QR allocation.

```sh
node --test --test-concurrency=1 tests/auth-service.test.js tests/lecture-service.test.js
node --test --test-concurrency=1 tests/auth-service.test.js tests/lecture-service.test.js tests/lecture-service-errors.test.js tests/lecture-contract.test.js tests/lecture-contract-metadata.test.js tests/lecture-identity.test.js tests/teacher-lectures.test.js tests/student-lectures.test.js tests/qr-lifecycle.test.js
node --test --test-concurrency=1 tests/browser-sessions.test.js tests/auth-contract.test.js tests/auth-contract-metadata.test.js tests/lecture-contract.test.js tests/lecture-contract-metadata.test.js tests/lecture-identity.test.js tests/teacher-lectures.test.js tests/student-lectures.test.js tests/lifecycle.test.js tests/qr-lifecycle.test.js
```

Private logs: `/tmp/sih-core-services-baseline.log`, `/tmp/sih-core-services-red.log`, `/tmp/sih-core-services-direct.log`, `/tmp/sih-core-services-regression.log`, `/tmp/sih-core-services-errors-red.log`, `/tmp/sih-core-services-final-regression.log`.

## Remaining work

Parent verification/review and integration are pending. Broader backend TypeScript conversion, other roadmap slices, hosted CI, institutional privacy/data/deployment approvals and final-topology capacity acceptance remain separate work. These checks establish this extraction's behavior on local fixtures; they do not establish deployment or capacity acceptance.
