# AI-1 planner and report presentation

Date: 2026-11-28. Follows report API commit `1fa286c`. The deterministic planner is implemented; full M1/M2, teacher overrides and browser-session auth remain separate work.

## Behaviour and arithmetic

`GET /api/attendance/planner?targetPercent=75&remainingClasses=10&subject=Physics` is student-only and always uses the authenticated student's full report scope. Client-supplied identities/counts cannot select someone else or change historical inputs. Responses are private/no-store. Present plus late count as attended; only completed frozen-roster eligible lectures form history. Corrections are read fresh; cancelled/scheduled lectures never enter the denominator.

The target is the student's chosen scenario, not an institutional threshold. It accepts 0.01–100 percent at 0.01 precision, parsed as integer basis points. The optional whole remaining-class count (0–1,000,000) is explicitly hypothetical, not a verified timetable. Leaving it blank preserves an unknown future schedule. Subject filtering is bounded literal contains matching.

BigInt rational arithmetic computes safe misses as `floor(10000*A/R) - T`, capped by the optional remaining count. Below target, safe misses are zero and fully-attended recovery is `ceil((R*T - 10000*A)/(10000-R))`. A missed lecture makes a 100% lifetime target unreachable; all-attended 100% history permits zero misses. Empty or incomplete history withholds advice. Subject filters cannot hide unclassified orphan history: unfiltered coverage is also checked conservatively. Output is always a forecast, never permission or an attendance decision.

The labelled dashboard form has loading/error/retry states, cancellation on unmount and result clearing when inputs change. It uses the existing Inter/white-panel/blue-action style, without new motion or a UI redesign. A rendered 390px screenshot was visually checked for readable labels/results and no horizontal overflow.

Student dashboard/history now show attended (present + late), completed-eligible scope and unknown-history warnings. History has server pagination, full-scope totals, retry, stale-request cancellation and explicit IST dates. Owner teacher rosters show Unknown for missing denominators and advisory timing-review notes without changing statuses.

## Verification

Four pure arithmetic tests use hand-derived thresholds/recovery/no-history/100%/impossible/unknown-schedule/invalid-input fixtures; all first failed against the stub. API regressions first failed for the missing route, then passed for authenticated scope, forged-ID isolation, corrections, cancelled/scheduled exclusions and incomplete/subject-filter coverage. Final full backend suite: **80 passed, 0 failed**.

Chromium/Playwright runs actual Next.js pages with synthetic intercepted API responses. Planner/history tests first failed before the UI, while null-percentage and pagination/retry regressions reproduced existing defects. Final browser suite: **7 passed**: mobile planner form/result, incomplete-history/API retry, late-inclusive history/coverage, teacher unknown denominators, pagination/retry, manual QR submission and teacher display reload/refresh. The latter two characterize existing flows; this is not camera-hardware or real-backend/browser end-to-end verification.

Frontend typecheck, production build and 2 existing unit tests passed. Lint passed with 25 existing warnings and no errors. Diff and local documentation-link checks passed. Playwright is a development-only addition; application dependency versions were not upgraded and existing advisories remain release work.

The independent reviewer hit its usage limit. Local review and the listed tests were completed; no independent approval is claimed. No real data, live database migration or deployment was used.

## Browser checks and remaining gates

From the frontend directory, run `npx playwright install chromium` once, then `npm run test:browser`. The harness owns a dev server at 127.0.0.1:3100 and synthetic API/account/token fixtures. Run one copy at a time and avoid sharing `.next` with a concurrent build. CI installs Chromium/system dependencies and runs the suite after build; hosted CI has not run yet. Setup follows official Playwright [web-server](https://playwright.dev/docs/test-webserver) and [CI](https://playwright.dev/docs/ci) documentation. An overlapping local run hit the occupied test port and was rerun sequentially; only final successful runs count above.

The forecast cannot guarantee later corrections, timetable changes or institutional exceptions. Real student data still requires institutional review. Next: audited teacher accommodation/overrides and the selected revocable browser-session cutover. Camera/no-device accessibility, QR display timing cleanup, feature parity, dependency remediation and capacity/recovery gates remain open.
