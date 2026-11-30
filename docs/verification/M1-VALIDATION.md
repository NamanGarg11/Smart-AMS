# M1 API request validation bounded slice

Recorded 2026-11-29. This delivers the request-validation slice of the approved roadmap; it does not mark M1 or the full roadmap complete. Verification uses synthetic accounts, local ephemeral HTTP ports and disposable MongoDB replica sets. No real student data or local environment files are required.

## Delivered contract

- Every lecture `:id` route accepts exactly 24 hexadecimal characters before any lecture query or mutation. QR status, refresh and stop require a session ID with hexadecimal UUID grouping. Malformed identifiers return 400; well-formed missing identifiers retain 404. Session authentication and account admission still run before these resource guards.
- Lecture create requires a plain object containing only `lectureNumber`, `lectureName`, `subject`, `class`, `section`, `date`, `startTime`, `endTime`. All eight fields are required strings. Text is trimmed, with bounds: lecture number 1–50, lecture name 3–100, subject 1–100, class 1–100, section 1–50 characters. Protected and unknown fields, operators, arrays, objects used as scalars, missing values and empty strings return 400 without writing a lecture.
- Lecture request dates are real `YYYY-MM-DD` calendar days, including leap-year validation. Missing dates and ISO timestamp request values return 400. The current create form already sends the date-input value in this format. New dates retain the existing midnight-UTC representation (`2028-02-29` becomes `2028-02-29T00:00:00.000Z`). No stored-date migration is performed.
- Duplicate creation lookup now uses the existing reporting day conversion: the requested Asia/Kolkata day is `[previous-day 18:30Z, request-day 18:30Z)`. This includes existing midnight-UTC records and legacy timestamps that fall in the same reporting day, and removes the server-local `toDateString()` cast. Literal boundary tests cover just before the start, the inclusive start and exclusive end. The existing teacher/lecture-number/class/section duplicate scope is retained.
- New time values require exact zero-padded `HH:MM`, from `00:00` to `23:59`; end must be strictly later than start, so overnight intervals are not accepted. Partial update validates only supplied fields, rejects an empty update, and validates the merged interval with stored values. Existing single-hour stored values such as `9:00` are compared numerically and remain unchanged when omitted; submitting `9:00` as a new value is rejected.
- Partial update retains ownership, role and active/completed checks before body validation, and retains owner/deletion/status predicates on its atomic write. Original start/end values are also predicates, so a concurrent timing edit returns 409 instead of persisting a stale invalid merged interval. A real MongoDB failpoint test delays the update, commits another valid timing edit, and checks 409 plus the final persisted valid range.
- Registration and login reject non-object bodies and require actual string credentials before trimming or normalization. Registration retains the existing ASCII name, employee-ID, role and password rules; student class is bounded at 100 and section at 50 characters, and email at 254. Supplied cohort fields must also be strings. Login retains its existing nonempty password policy, including existing fixture passwords. Both endpoints retain the 72 UTF-8-byte bcrypt ceiling. Institution-managed teacher registration remains 403; student registration and existing email normalization remain unchanged.
- JSON and URL-encoded bodies are limited to 64 KiB instead of 10 MiB. Oversized bodies return the existing safe JSON 413 response before route handlers mutate identity or lectures. Current request schemas are small scalar payloads: QR text is capped at 4096 characters and correction reasons at 1000; there is no file-upload/import API in this slice. HTTP verification confirms a 4096-character QR string reaches normal protocol validation rather than the parser ceiling.

## Red/green evidence

Before production changes:

```sh
node --test apps/api/tests/validation.test.js
```

The initial 9-test run had 1 pass and 8 expected failures: malformed lecture identifier returned 500, malformed QR session returned 404, missing date returned 500, protected create field was accepted with 201, duplicate day was accepted with 201, empty partial update returned 200, oversized registration class was accepted with 201, and array email authenticated with 200. These were real HTTP requests against disposable MongoDB.

The additional race and parser checks were also run red:

```sh
node --test --test-name-pattern='concurrent timing|oversized JSON' apps/api/tests/validation.test.js
```

Both failed for the intended missing behavior: the stale timing write returned 200 rather than 409 without snapshot time predicates, and the previous 10 MiB parser returned route validation 400 rather than parser 413 for a body over 64 KiB.

Focused final verification:

```sh
node --test apps/api/tests/validation.test.js apps/api/tests/security.test.js apps/api/tests/browser-sessions.test.js apps/api/tests/request-limits.test.js apps/api/tests/request-budget.test.js
```

Result: **55/55 tests passed across five suites**, including 13 validation tests, in 12.64 seconds. `git diff --check` also passed. Full local verification then ran root `npm test`: **167/167 backend tests and 11/11 frontend unit tests passed, with zero failures**. Root `npm run test:browser` passed **55/55 Chromium checks in 1.6 minutes**. The frontend unit run emitted the existing Node module-type warnings. These are local results; hosted CI has not run, and physical-camera, production-topology and capacity acceptance remain open.

## Remaining scope and limits

Duplicate creation remains an application pre-check, not an atomic uniqueness guarantee; concurrent creates or later partial edits can still produce the same business-key duplicate. No new unique index or database migration is introduced. Non-timing concurrent edits retain the existing last-write behavior; timing, ownership and lifecycle fences are preserved. Existing invalid legacy records are not repaired. Authentication unknown fields remain ignored by the existing explicitly selected controller fields; lecture input uses the strict eight-field allowlist. This slice does not change feature flags, deadlines, account quotas, attendance eligibility or session lifecycle policy. Deployment, institutional data/privacy approvals and production capacity validation remain outside this verification.

Subsequent evidence: the [atomic lecture identity slice](ATOMIC-LECTURES.md) addresses the duplicate race and concurrent identity edits after its required write-paused audit/backfill/index migration. This paragraph preserves the earlier slice's historical limits; no real-database migration has been applied.
