# M1 bounded transaction retries

Date: 2026-11-29. A bounded transaction-orchestration slice; full handler deadlines, shared limiting and release acceptance remain open.

## Delivered

All six application transaction call sites now use `runTransaction`: registration, login, logout-all, attendance correction, QR start and Stop/expiry. The helper uses the driver's public Core API with at most three transaction callback attempts, at most two commit calls per attempt, and an eight-second monotonic budget checked before new attempts and before commit. Commit commands retain the existing three-second ceiling and can use a shorter initial budget.

Transient callback failures abort before a fresh attempt. Unknown commit results retry only commit, never the callback; repeated unknown results return a temporary uncertain-outcome error. Commit execution timeouts are not retried. Exhausted callback retries return a temporary busy error, while business errors preserve their original identity/status. Cleanup aborts active transactions and ends sessions without replacing the original outcome with a cleanup error. An allowlisted HTTP adapter exposes only the fixed safe status/code/message for these helper outcomes across authentication, corrections and all QR lifecycle paths.

The [MongoDB Core API guidance](https://www.mongodb.com/docs/drivers/node/v6.x/crud/transactions/) distinguishes whole-transaction retries for transient errors from commit-only retries for unknown results. This implementation adds finite attempt and elapsed-budget limits to those paths. The driver's individual commit call can itself retry once; the application does not claim that two commit calls always mean exactly two wire commands.

Callbacks must use the supplied session for every operation, load/create mutable documents inside each attempt and avoid external effects or sending HTTP responses. The six current callbacks satisfy that contract. Unlike Mongoose's convenience wrapper, this helper does not restore externally retained document change-tracking state after rollback; callers must not introduce those documents into retries.

## Verification

The same assertions first exercised the legacy application runner, `connection.transaction(..., { maxCommitTimeMS: 3000 })`: expired callback writes committed, repeated transient errors succeeded on a sixth callback, and unknown commits continued beyond the new commit cap. Those three new-behavior tests failed, while three rollback/commit characterization cases passed. After implementing the helper, the tests import the actual helper and preserve their assertions.

The success-after-unknown failpoint initially assumed a native retry for an unknown-only label. The Core API made one commit call per application call for that label, so two injected failures correctly exhausted the new two-call cap. The fixture was corrected to inject one unknown failure before success; the separate exhaustion fixture retains repeated unknown failures. The failed intermediate full run contained only this fixture failure and is not counted as final verification.

Owned disposable MongoDB failpoints exercise real command failures, transactions, rollback and command monitoring. No application database, real student data or deployment is involved.

Independent review found QR HTTP catches discarding helper outcomes and, in refresh, suggesting a blind retry. A real Stop-commit failpoint test reproduced the generic 500 and then passed with the safe 503/code/review guidance after the allowlisted adapter was wired in. Its cleanup releases only the owned synthetic transaction whose commits the failpoint rejected; it does not imply uncertain production transactions can be assumed rolled back.

Final local checks on Node 22.23.5/npm 12.2.3: **136 backend tests, 11 frontend unit tests and all 55 Chromium checks passed**, with no failures, cancellations or skips. The browser suite includes real Next → Express → disposable MongoDB sessions. The focused transaction/lifecycle run passed 20 tests. Independent review's HTTP outcome finding was fixed and its follow-up found no remaining actionable issues. Documentation-link, staged-content and whitespace checks passed before committing. Frontend source/configuration and dependencies did not change, so the previously passing frontend type/lint/build and dependency audit were not repeated. Hosted CI and production topology were not exercised.

## Limits and rollback

This is a cooperative budget for retry orchestration, not a hard eight-second callback or HTTP deadline. Existing stage limits still bound individual database waits, and an in-flight command may complete after the cooperative budget. Password hashing and arbitrary application waits are not interrupted. Absolute response deadlines and prevention of late nontransactional writes remain the next slice.

An uncertain commit may already have succeeded. The application must inspect current state before explicitly retrying; natural-key scan recovery, expected-revision corrections and durable session authority remain authoritative. No new application mutation replay or insecure rollback was introduced.

If orchestration must be rolled back, restore the six call sites together and retain the patched driver, per-stage limits, commit-command caps, authorization and atomic audits. Restoring the convenience runner also restores its longer retry behavior and must not be described as preserving the new budgets.
