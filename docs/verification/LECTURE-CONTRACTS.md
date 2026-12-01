# Lecture transport contract verification

Date: 2026-12-01. Bounded ADR-003/Phase 8 slice; complete Phase 8 acceptance
remains open. HTTP checks use synthetic accounts and an owned MongoDB 8.2.6
memory replica set. No runtime handlers, models, middleware, security policy,
dependencies or lockfiles changed.

## Scope

The canonical `docs/api/openapi.yaml` adds six existing operations:

| Method | Path | Operation ID |
| --- | --- | --- |
| POST | `/api/lectures` | `createLecture` |
| GET | `/api/lectures` | `getTeacherLectures` |
| GET | `/api/lectures/student` | `getStudentLectures` |
| GET | `/api/lectures/{id}` | `getLecture` |
| PUT | `/api/lectures/{id}` | `updateLecture` |
| DELETE | `/api/lectures/{id}` | `deleteLecture` |

Alongside the planner, eight auth operations and four teacher QR operations, this
is 19 operations over 16 paths. All 13 prior paths and 89 prior components retain
their parsed values. Each lecture operation requires authenticated environment
cookie alternatives, without an anonymous alternative. Teacher list/create are
teacher-only; student list is student-only. Detail allows the owning teacher or
an eligible student. Update/delete require the owning teacher. Unsafe Origin and
cookie-bound CSRF checks precede body parsing/authentication. ObjectId hex accepts
either case and Mongoose casts it to the same identity.

Teacher list accepts only scalar page/limit/status/class/sortBy. Student list
accepts only scalar page/limit/date. Pagination defaults to 1/10, with maxima
100000/100 and no leading zero/sign/fraction/exponent wire values. Empty class
is accepted and unused; class is otherwise exact and untrimmed. Student date is
a valid calendar day spanning UTC+05:30. Stable date/status/attendance ordering
and full filtered summary counts are recorded. Reads share 180/account/minute;
mutations share 60. Retry and requestId distinctions cover parser/authentication,
CORS/CSRF, role/ownership, validation/state/duplicates, conflicts, quotas,
readiness/counter/authority, operation controller failures and global timeout.

Create input has eight required editable fields. PUT currently accepts a nonempty
partial update of those same fields, rejecting unknown/server-owned fields.
Text is trimmed and bounded using JavaScript UTF-16 lengths; request date must
round-trip as a real YYYY-MM-DD day, new times require HH:MM, and end must exceed
start after merging updates. JSON Schema describes the authoritative calendar,
trimmed UTF-16 and cross-field comparison rules without claiming to enforce what
it cannot express. JSON and URL-encoded raw padding remain accepted. Historical
stored single-hour times remain readable and can survive unrelated updates.

The natural identity remains teacher/lectureNumber/class/section/India day.
Duplicates return 400, including identities reserved by deleted rows; guarded
update/delete conflicts return 409. This contract does not apply the real-database
migration required by [atomic lecture identity](ATOMIC-LECTURES.md).

## Transport types and compatibility

Closed raw `CreatedLecture` differs from derived `Lecture`: create omits late,
attended, percentage and coverage fields. Reads exclude roster and identityDay,
but currently expose rosterFrozenAt, deletedAt, attendanceRevision, __v and
creation/update timestamps where present. The contract retains those existing
metadata fields and legacy omission/null boundaries. It does not claim those
existing projections hide all internal model metadata. QR start/end and active
session ID are always string or null on reads.

Frozen counts include eligible present+late only; absent is clamped at zero,
percentage is rounded, and an empty frozen roster yields zero. Unknown coverage
yields null percentage and retains stored total/absent values, including null.
Student list falls back to current cohort only when rosterFrozenAt is absent;
detail eligibility uses its truthiness, so a legacy explicit null can behave
differently. Those differences are documented rather than changing runtime policy.

Generated `packages/contracts/src/api.d.ts` remains the sole transport type source.
Web Lecture, TeacherLecturePage, create/update input and teacher/student query
aliases derive from it. All six Axios methods have canonical request/response
types; page/limit remain numbers at the caller and serialize as wire decimals.
Compile-only fixtures lock those types, nullable QR fields, legacy nullable totals,
raw create versus derived reads, and partial updates. Runtime UI cancellation,
retry and control flow are unchanged; existing QR clients are untouched.

## Implementation evidence

The initial real-HTTP RED failed **6/6** specifically on undocumented operation
successes. The first GREEN passed those six operations. Expanded checks initially
passed 15/16; the failure was a test fixture missing required Attendance.qrSessionId,
corrected with a synthetic session ID. The final selection passed **18/18**, with
no failures/skips, in **10.405 seconds**: 16 real-HTTP cases and two metadata checks.

HTTP coverage checks success DTOs; rejection of injected roster/identityDay,
credential and arbitrary fields; raw-create/read differences; frozen eligible
counts and zero/unknown ordering; full filtered summary and bounded pagination;
legacy null/missing fields and single-hour times; role/owner/current/frozen cohort
boundaries; deleted results; strict scalar filters and India day edges; padded and
URL-encoded bodies; UTF-16/calendar/time/body validation; duplicate/state guards;
update/delete 409; CSRF-before-parser, CORS/body bounds; shared read/write quotas;
readiness/counter/authority 503; representative controller 500 requestId variants;
and global 504 matching body/header requestId.

The compare-and-set 409 checks replace the model update result with null through
the existing Node test mock API, exercising real HTTP routing/controller/schema
output. They do not independently recreate a concurrent database race. Durable
identity/concurrency evidence remains in ATOMIC-LECTURES.md. Shared fault checks
are representative, not an exhaustive operation-by-operation fault matrix.

Commands run from the repository root:

```sh
npm run contract:generate
npm run typecheck
node --test --test-concurrency=1 \
  apps/api/tests/lecture-contract.test.js \
  apps/api/tests/lecture-contract-metadata.test.js
git diff --check
```

Generation and root API/web typecheck passed. Both independent code reviews are
clear, with no actionable findings. Independent root `npm test` passed the complete
API suite **275/275** and web units **14/14**, with no failures or skips. Independent
contract/schema drift, root API/web typecheck and zero-warning strict lint passed.
Parsed comparison confirmed all 13 prior paths and 89 prior components unchanged,
with exactly six added lecture operations (19 total operations over 16 paths).
A fresh configured-origin production build passed, followed by the complete
production Chromium suite **80/80** in **1.2 minutes**, with no failures or skips.
Final independent integrity verification confirmed all **246 frozen
non-documentation files unchanged**. The source manifest SHA-256 is
`616d0f95d78dd69dfcba780dcdd7e92bf0261ce3b88c0fa87a956798152fafba`.
All owned API/Next/MongoDB processes exited and ports 3100/3101 are free; no
process kills were needed. Nine owned MongoDB paths captured from process argv
were removed, with no new post-start MongoDB directories left. Unrelated earlier
directories and listeners were retained. No current hosted CI result is claimed
by these local checks.

Independent logs are under `/tmp/sih-lecture-contract-independent-20261201/`:
`root-test.log`, `contract-check.log`, `typecheck.log` and `lint.log` record the
passing checks; `semantic-contract-comparison.json` records preserved prior
objects and the operation/path counts. `build.log` and `browser.log` record the
passing production checks. `verification-summary.json` records the final integrity
and cleanup result (`cleanup.passed: true`). The evidence directory contains 24
files, uses mode 0700 and all evidence files use mode 0600. These are local
ephemeral evidence, not committed artifacts.

The independent checks used these root commands:

```sh
npm test
npm run contract:check
npm run typecheck
npm run lint
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu npm run build
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu \
PLAYWRIGHT_SERVER_MODE=production npm run test:browser
```

The origin is synthetic; these local commands do not publish a site or contact
that host. Full Phase 8 and external acceptance remain open.

Ephemeral private mode-0600 implementation logs are
`/tmp/sih-lecture-contract-red.log`, `/tmp/sih-lecture-contract-green.log`,
`/tmp/sih-lecture-contract-generate.log` and
`/tmp/sih-lecture-contract-typecheck.log`. They contain check output, not raw
student data, QR payloads, session credentials or application payload dumps.

## Remaining work

Attendance/scanner, report and override contracts, broader backend TypeScript and
service extraction remain open, as do full Phase 8, manual accessibility,
capacity, institutional privacy and deployment acceptance. No real data import,
real-database migration, deployment or hosted CI result is claimed by this local
slice. Existing runtime validation remains authoritative; no runtime validator,
framework rewrite or new dependency was introduced.
