# Global teacher lecture attendance sorting

Date: 2026-11-30. Bounded Phase 4 implementation slice; full M2, live index/query-plan validation, capacity measurements and release acceptance remain open. Independent code-quality and antipattern reviews reported no findings for this slice.

## Contract and implementation

`GET /api/lectures?sortBy=attendance` orders the full owner-scoped, nondeleted lecture collection after the existing status/class filters, before skip/limit. Existing page/limit bounds and safe scalar-filter validation apply; repeated or malformed sort values remain 400. Date and Status sorting retain their behavior.

The primary sort is the displayed rounded attendance percentage, highest first: current present + late records belonging to the frozen roster divided by its number of roster slots. Corrected absent records and out-of-roster records do not count. Known empty rosters are 0%; unknown historical rosters are null and follow all known percentages, including 0%. Percentage ties use descending date, start time and `_id`. Incomplete legacy roster rows still occupy denominator slots, matching the existing DTO. The pipeline uses `floor(percentage + 0.5)` to match nonnegative JavaScript `Math.round`; MongoDB `$round` would round .5 ties to even.

MongoDB selects only the bounded ordered page of IDs. Node hydrates those IDs in order and reuses `withAttendanceCounts` for the existing private-roster-free DTO and authoritative active QR session state. No unbounded lecture fetch or local percentage sort is used. The configured database maxTimeMS and request-budget model middleware continue to guard aggregation/hydration/DTO queries. No dependency, schema, startup index or migration change is required; the existing explicit index migration includes Attendance `lecture_status` (`lectureId`, `status`). No live database or migration was operated.

The list enables **Attendance (highest first)**, explains that unknown rosters appear last and resets to page 1 on selection. Existing cancelled/out-of-order reads remain protected. The completed-roster weighted attendance card keeps its independent report scope.

Primary references checked: MongoDB [`$lookup` variables and `$expr`](https://www.mongodb.com/docs/manual/reference/operator/aggregation/lookup/), [`$sort` and unique tie-breakers](https://www.mongodb.com/docs/manual/reference/operator/aggregation/sort/), and [`$round` ties-to-even behavior](https://www.mongodb.com/docs/manual/reference/operator/aggregation/round/). The aggregation follows the repository's existing report pipeline patterns; these references do not establish a capacity or index-plan claim.

## Verification

Tests use synthetic users/rosters and disposable MongoDB 8.2.6 replica sets. Initial `node --test apps/api/tests/teacher-lectures.test.js` was **RED: 5 passed, 2 failed**, with both new attendance requests returning 400 instead of 200. Initial `env -u PLAYWRIGHT_SERVER_MODE npm run test:browser --prefix apps/web -- teacher-lectures.spec.ts --grep 'changing server sort'` was **RED: 1 failed**, because the enabled attendance option was absent. A follow-up incomplete-roster denominator fixture was **RED: 6 passed, 1 failed**, reproducing a page-order/DTO-percentage mismatch, then passed after using the full roster length.

Focused checks after implementation:

- `node --test apps/api/tests/teacher-lectures.test.js apps/api/tests/student-lectures.test.js apps/api/tests/request-budget.test.js`: **18 passed, 0 failed**. Teacher coverage includes global multipage ordering, owner/deleted/status/class exclusion, late/corrected absent and out-of-roster records, known empty/zero vs unknown, half-up 12.5→13 and rounded ties by date/time/ID, beyond-last-page behavior, private DTOs and active QR links. Student reads and request-budget regressions also pass.
- `env -u PLAYWRIGHT_SERVER_MODE npm run test:browser --prefix apps/web -- teacher-lectures.spec.ts`: **11 Chromium checks passed** against the default dev server, including Date→Status and Date→Attendance page reset, actual sort query selection, old-page request cancellation, real session links and existing teacher retry/start/navigation checks. API responses for these focused UI cases are intercepted synthetic fixtures. Playwright emitted existing NO_COLOR/FORCE_COLOR environment warnings.
- `npm run typecheck`: **passed** (`tsc --noEmit`).
- `npm run lint`: **passed**, zero warnings/errors (`eslint --max-warnings=0`).
- `git diff --check`: **passed**. Changed-document relative links also resolve.

Final independent verification against the frozen implementation on 2026-11-30:

- Root `npm test`: **API 178 passed, web 13 passed, 0 failed**. The web tests emitted existing Node module-type warnings.
- Root `npm run typecheck` and `npm run lint`: **passed**, with lint enforcing zero warnings/errors.
- `env -u SITE_ORIGIN API_PROXY_TARGET=http://127.0.0.1:3101 npm run build`: **passed**.
- `env -u SITE_ORIGIN PLAYWRIGHT_SERVER_MODE=production npm run test:browser`: **64 Chromium checks passed in 45.0 seconds** against the production build. Playwright emitted the existing NO_COLOR/FORCE_COLOR environment warnings. Browser API responses use intercepted synthetic fixtures; the API suite separately exercises disposable MongoDB.
- Independent code-quality and antipattern reviews: **no findings**.

Final independent local logs: `/tmp/sih-sort-final-tests.log`, `/tmp/sih-sort-final-typecheck.log`, `/tmp/sih-sort-final-lint.log`, `/tmp/sih-sort-final-build.log`, `/tmp/sih-sort-final-browser.log`.

Focused/red-green local logs: `/tmp/sih-attendance-sort-api-red.log`, `/tmp/sih-attendance-sort-browser-red.log`, `/tmp/sih-attendance-sort-denominator-red.log`, `/tmp/sih-attendance-sort-api-green.log`, `/tmp/sih-attendance-sort-browser-green.log`. These disposable logs are not committed artifacts. The focused browser checks also save mobile screenshots under `/tmp`; no new visual inspection claim is made here.

## Limits and rollback

The ranking, hydration, counts, summary and QR reads are separate reads, not a transactional snapshot. Concurrent corrections, roster/session transitions or deletions can change displayed counts and page membership between reads. Stable ties do not make offset pages immutable under concurrent writes. The hydration query reapplies the current owner/deleted/status/class filter.

The database still computes attendance across all matching lectures; functional tests do not establish production latency, memory use, capacity or actual index selection. Hosted CI, live query plans, load/capacity measurements and broader manual accessibility/device acceptance were not run for this slice. No real student data, institution privacy approval, deployment or full milestone completion is implied.

Rollback can disable the attendance UI option and remove this sort branch while preserving existing Date/Status reads, shared DTO rules, roster history and corrections. No data rollback or index removal is required.
