# Attendance report transport contract verification

Date: 2026-12-01. Bounded ADR-003/Phase 8 slice; full Phase 8 acceptance remains open. Tests use synthetic accounts and an owned MongoDB 8.2.6 memory replica set. Runtime API handlers, models, middleware, security policy, dependencies and lockfiles are outside this slice.

## Scope

| Method | Path | Operation ID |
| --- | --- | --- |
| GET | `/api/attendance/student` | `getStudentAttendance` |
| GET | `/api/attendance/student/{studentId}` | `getTeacherStudentAttendance` |
| GET | `/api/attendance/lecture/{lectureId}` | `getLectureAttendance` |
| GET | `/api/attendance/report` | `getAttendanceReport` |

These four existing operations extend the canonical partial OpenAPI contract to 23 operations over 20 paths. Parsed comparison against `82abd2a` confirmed all 16 prior paths (19 operations) and all 110 prior components retain their values. Cookie alternatives require authentication; safe GETs need no Origin or CSRF header. Supplied disallowed Origin is rejected before API privacy headers. Supplied bodies still encounter global parsing. Reads share 180/account/minute. Readiness/counter 503 responses set Retry-After: 1; authority 503 retains cookies without that header. Controller 500 fallbacks have no body requestId; global unexpected errors and response-budget 504 include it.

Student statistics count completed frozen-roster eligibility, including deleted completed lectures; present and late count as attended. History is a separate all-status record projection and can include scheduled/cancelled lectures. Populated lecture identity/timing is an object; orphan lecture identity remains a string. Native historical mark/status/correction fields may be omitted, with nullable status/marks/corrections retained. Coverage identifies filtered legacy, orphan and legacy-cohort gaps. The planner's existing coverage component is unchanged: its unfiltered-baseline description differs from the report's filtered coverage semantics.

Teacher student-history reads scope records and denominators to owned lectures. Target IDs are syntax-validated without requiring target existence or student role/cohort membership; missing targets can return empty 200. Only owner roster reads return a missing-resource 404. Foreign roster ownership returns 403. Roster snapshots intentionally expose authorized public student identity, including email when present; this is not anonymous reporting. Optional/null legacy snapshot identity remains optional/null. Frozen rosters include missing-record absences and exclude unexpected records from displayed rows while counting them. Legacy denominators remain null. Boundary flags are evidence for review, never automatic status changes. Override availability retains its existing flag/known-roster/status/deletion gates. Owner roster GET consumes no filters or pagination and reads all attendance/evidence; this existing scalability limitation remains open.

Teacher aggregate reports count completed owned lectures, including deleted lectures. BSON-date frozen rosters establish known denominators. Unknown denominators/percentages remain null; empty summary average is zero and an all-unknown summary average is null. Summary attendance is weighted by known roster opportunities, not a mean of row percentages; present plus late count as attended and percentages round half upward. Summaries and coverage cover the complete filter scope before pagination.

Filtered reports accept strict scalar page/limit/date/subject/class/section values and ignore unknown query keys. Page/limit default to 1/10 and cap at 100000/100, without leading zeros, signs, fractions or exponents. Date bounds include complete Asia/Kolkata days; two bounds allow at most 366 days difference and one-sided ranges are unbounded. Subject is an untrimmed literal case-insensitive substring; cohort values are exact. Empty text is ignored. Text is limited to 100 JavaScript UTF-16 code units, which JSON Schema's Unicode code-point maxLength cannot exactly express.

## Types and compatibility

Closed projection schemas exclude credentials, IP/device data, QR metadata, audit details and raw roster/internal lecture fields. Generated transport types drive the three existing Axios read methods, report query types, history rows and owner roster page. The correction UI takes a projection of the canonical roster row; correction/audit transport contracts remain outside this slice. Compile-only fixtures cover method/query identity, numeric page callers, linked/orphan lecture union, optional/null historical fields, optional frozen identity and nullable denominators. Small render guards display unknown/unrecorded legacy fields instead of creating invalid dates or throwing on omitted status/name. Added browser regressions exercise those boundaries.

## Implementation evidence

Initial real-HTTP RED failed **4/4**, each specifically because an actual 200 lacked an operation validator. Initial GREEN passed those same four requests after additive contracts. Private mode-0600 logs: `/tmp/sih-report-contract-red.log` and `/tmp/sih-report-contract-green-initial.log`.

The expanded selection initially passed 18/19. One test incorrectly expected a single eligible lecture while its second owned frozen-roster fixture also included the target without an attendance record; correcting that expectation preserved the distinction between history rows and eligibility. The expanded report HTTP/metadata selection then passed **19/19** in **10.535 seconds**. After replacing unsupported AJV format annotations with ISO timestamp patterns, the pre-review focused report HTTP/metadata and existing report/planner selection passed **37/37** in **18.680 seconds**, with no skips/failures. It includes 17 new real-HTTP checks, two new metadata checks and 18 existing report/planner checks.

Focused cases cover known/missing/late/absent eligibility, deleted/cohort-moved history, linked/orphan lecture projection, native omitted/null marks and correction fields, literal/paged/IST filters and ignored unknown keys, teacher target/ownership boundaries, weighted/null/empty/rounded aggregate semantics, frozen optional/null owner identity, missing rows, unexpected rows, review classifications and feature eligibility. Closed schemas reject injected private identity/credential, device, QR, raw roster and audit fields. Representative real-HTTP failures cover auth/role/CORS, 429, draining/counter/authority 503, student/report controller 500, and aggregate response-budget 504. These are representative shared failure checks, not an exhaustive endpoint fault matrix; 413/global malformed-body/unexpected-error envelopes are declared from the existing middleware and shared schemas rather than independently injected for every operation.

Review identified that native historical `status` can also be explicitly null. A targeted real-HTTP RED failed specifically on that schema type/enum; the history-only schema, native fixture, nullable browser row and compile fixture were corrected. Targeted real-HTTP GREEN passed **1/1** in **8.458 seconds**. Roster and aggregate status types were not widened. The full 37-case selection was not rerun by the implementation author after this narrow review fix; independent full API verification subsequently passed 294/294.

Generation, canonical schema/drift checking, root API/web typecheck and `git diff --check` passed. Restoring web dependencies from the separately patched lockfile with `npm ci --prefix apps/web` reported zero vulnerabilities. Implementation checks were scheduled serially around that independent security fix. Three browser regressions are added for the minimal legacy render guards. Both independent reviews are clear after the null-status correction. Independent full API/web unit, contract/type/lint checks passed as recorded below. A fresh configured-origin production build and all 83 production Chromium checks passed as recorded below. Final frozen-source integrity and owned-resource cleanup checks passed; no report hosted CI, deployment or publication success is claimed.

Commands run from the repository root:

```sh
node --test --test-concurrency=1 apps/api/tests/report-contract.test.js apps/api/tests/report-contract-metadata.test.js apps/api/tests/reports.test.js
npm run contract:generate
npm run contract:check
npm ci --prefix apps/web
npm run typecheck
git diff --check
```

Additional private mode-0600 implementation logs are `/tmp/sih-report-contract-expanded.log` (first expanded run), `/tmp/sih-report-contract-expanded-green.log`, `/tmp/sih-report-contract-final-focused.log`, `/tmp/sih-report-contract-generate.log`, `/tmp/sih-report-contract-check.log`, `/tmp/sih-report-contract-typecheck.log`, `/tmp/sih-report-contract-web-install.log` and `/tmp/sih-report-contract-preservation.log`, `/tmp/sih-report-contract-null-status-red.log` and `/tmp/sih-report-contract-null-status-green.log`. These are ephemeral local evidence, not committed data artifacts.

## Independent verification

Independent `npm test` passed **294/294 API tests** and **14/14 web unit tests**, with no failures/skips, in **65.95 seconds**. Fresh contract/schema drift, root API/web typecheck and zero-warning strict lint passed. The installed shared web dependency tree uses the separately patched `cross-spawn` **7.1.2**. Both independent contract/code reviews are clear after the history-only nullable-status correction.

A fresh configured-origin production build passed in **16.38 seconds**. The full production Chromium suite passed **83/83** in **52.1 seconds** (command wrapper **52.69 seconds**), including all three new legacy-field regressions, with no retries/failures. The commands ran from the root with the synthetic origin below; they do not deploy a site or contact that host:

```sh
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu npm run build
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu \
PLAYWRIGHT_SERVER_MODE=production npm run test:browser
npm audit --prefix apps/api --audit-level=high --json
npm audit --prefix apps/web --audit-level=high --json
```

Both fresh dependency audits reported **zero vulnerabilities** at every severity and exited 0. Full Phase 8, capacity, institutional and deployment acceptance remain open.

The verifier confirmed all **251 frozen non-documentation source files unchanged**, with manifest SHA-256 `71637651a61c37a4e21fa2103812b8b1e571347d8b6f92e345cc34643b300651`. All 16 prior paths and 110 prior components remain semantically unchanged; the contract now covers 23 operations over 20 paths.

Private evidence is under `/tmp/sih-report-contract-independent-20261201/` (directory 0700; evidence files 0600). `tests.log`, `contract.log`, `types.log` and `lint.log` record completed checks; corresponding `*-result.json` files record command completion. `source-before.json`, `source-after.json` and `source-changes.json` record source integrity. `build.log` and `browser.log` record the passing production checks. Fresh `audit-api.log` and `audit-web.log` each report exit 0 and zero vulnerabilities at every severity. Final frozen-source integrity and owned-resource cleanup checks passed.

Final integrity confirmed all 251 frozen non-documentation files unchanged with the manifest digest above. Every captured owned process exited. All **24 captured owned MongoDB paths** obtained from owned process arguments were removed; **11 pre-existing unrelated MongoDB directories** were retained. Ports **3100/3101** are free, and unrelated listeners on **5173/8000/55432** were preserved. `final-summary.json` records command results, resource ownership/cleanup and audit counts; `evidence-sha256.json` records evidence digests. The evidence directory is mode 0700 and every evidence file is mode 0600. These are ephemeral local artifacts, not committed student data or release/deployment proof.

Priority dependency-fix CI run `46583599478` succeeded for that separate security commit. It is not a hosted CI result for this report-contract work.

## Remaining work

Attendance marking/scanner, retired QR retrieval, correction and audit contracts; broader backend TypeScript/service extraction; full Phase 8; manual accessibility; sustained capacity; institutional privacy/data approvals; and deployment acceptance remain open. No real data import, migration, deployment or publication occurs in this slice.
