# M2 student schedule and dashboard reads

Date: 2026-11-29. This bounded slice fixes student calendar queries, schedule pagination and dashboard read states. Full milestones and release acceptance remain open.

## Delivered

`GET /api/lectures/student` accepts only scalar `page` (1–100000), `limit` (1–100, default 10) and optional `date=YYYY-MM-DD`. Invalid calendar dates, repeated/unsupported filters and invalid bounds return safe 400 responses without echoing values. A supplied date selects the complete Asia/Kolkata calendar day, including instants before UTC midnight, using the same day rules as reports. Filtering precedes counts and pagination; the Date/Time/ID sort is stable and pagination fields are numbers.

Frozen membership remains authoritative after a student changes class. The fallback for unsnapshotted lectures requires an actual current class and section; missing cohort fields cannot broaden access to malformed legacy rows. Deleted lectures and foreign/nonmember snapshots remain excluded. This schedule endpoint does not replace retained historical attendance reports.

The student schedule uses an associated India-day date input, Today/All dates controls, server pagination and page clamping after shrinking results. Date/page changes cancel obsolete requests, and failed reads have visible retry states instead of empty-day claims. The dashboard uses the same India-day helper, previews five lectures and links to the full schedule with its actual day count. Its personal attendance statistics continue to come from the full report, including present+late; read errors show unavailable values rather than zero. Recent attendance timestamps use IST. The deterministic planner and its independent coverage/error rules remain unchanged.

## Verification

Backend regressions reproduced the UTC-boundary/filter-validation defects before the query change; the existing frozen-membership case already passed. Added coverage checks missing cohort fields against malformed synthetic legacy rows, stable tied-row paging, calendar validation and role/deleted-row denial. Five initial browser regressions failed before the UI changes, then passed, including an India-midnight clock while the browser uses Los Angeles time. A follow-up case checks shrinking page counts and omission of the date filter for All dates.

Older synthetic empty-schedule fixtures were updated to include pagination, which the real API already returned. No fallback to the visible preview length was introduced. The India-day unit cases cover UTC midnight, month and year transitions. Independent review found no actionable defect and suggested the additional cohort/page-clamping cases.

An initial combined full check ended without final backend totals and before browser cases started (the frontend command ended by SIGTERM), leaving its local fixture servers behind. Those specific test processes were stopped; no application change or passing result was inferred from the interruption. Sequential reruns are recorded below. Visual review also found conflicting primary/secondary link classes hiding a CTA label; separating those styles restored legible scan navigation before the fresh production build.

Final local verification on Node 22.23.5/npm 12.2.3: **122 backend tests, 7 frontend unit tests and 54 Chromium checks passed**. The full browser suite includes one actual Next → Express → disposable MongoDB integration and 53 synthetic intercepted API cases. Typecheck, lint and a fresh production build passed; lint retained 9 warnings and no errors. Both final 390px student screenshots were visually inspected with readable controls and no horizontal overflow. Local documentation links and `git diff --check` passed. Hosted CI remains unexecuted.

## Limits and rollback

Read groups are not transactional snapshots across simultaneous schedule/attendance changes. Offset ordering does not make pages immutable during writes, and live QR flags refresh on reads rather than continuous polling. New read cancellation/timeouts do not replace server/DB handler deadlines or bound a first uncached CSRF bootstrap. Physical devices and broader keyboard/screen-reader/timing acceptance, final query plans/capacity, index rollout and institutional gates remain open.

No live migration, deployment or real student data was used. Roll back the date/query adapters and UI together; preserve frozen eligibility, history, signed QR policy and durable browser-session authorization. See the [execution plan](../EXECUTION.md) for wider acceptance.
