# M2 teacher dashboard and lecture list

Date: 2026-11-29. This bounded slice fixes teacher dashboard/list reads and navigation. Full M2, broader API hardening, capacity and release acceptance remain open.

## Contracts and behavior

`GET /api/lectures` retains owner scoping and excludes soft-deleted lectures. It accepts only `page` (1–100000), `limit` (1–100, default 10), `status=scheduled|active|completed|cancelled`, `class` (bounded scalar text) and `sortBy=date|status` (default date). Invalid/repeated/unsupported filters return a safe 400 without echoing values. Both sorts include an ID tie-breaker, and filters precede pagination/counts. Pagination numbers are JSON numbers.

The response adds `summary: { totalLectures, activeSessions }` covering the full filtered collection, independent of the requested page. Active counts join actual active QR sessions to owned/nondeleted lectures, exclude future/expired/stopped sessions, apply the legacy 60-second compatibility cap and count each lecture once. Rows likewise derive live QR state and `activeQrSessionId` from the session collection rather than stale lecture flags. Only the session identifier/timing is returned; no token or QR payload is exposed through this path.

The shared lecture DTO keeps `presentStudents` present-only, adds `lateStudents`/`attendedStudents`, derives totals from frozen rosters and excludes out-of-roster attendance when a snapshot is known. `attendancePercentage` is present+late divided by that roster; missing historical snapshots produce null percentages and `rosterCoverage=unknown`. Scheduled lectures explain that their roster freezes at attendance start; historical gaps remain explicit. Roster identities remain excluded. These additive fields are also available to existing single-lecture/student readers; their broader UI follow-up is not declared complete here.

The teacher dashboard now uses full-scope totals and correct per-row percentages, with functional attendance links replacing an inert delete control. The list adds server pagination, Date/Status sorting, page reset/clamping and actual session-UUID View QR links. The previously inert attendance-sort option is disabled explicitly until a correct global implementation is delivered; it never sorts only the visible page.

The list's attendance card reuses the existing weighted completed-roster report summary. It includes retained completed history and explains that scope; its percentage is independent of the visible lecture page. Unknown historical coverage is surfaced rather than replaced with zero. Read failures show unavailable/error/retry states rather than empty dashboards. Aborted/out-of-order responses cannot overwrite a newer page or sort. QR Start uses a synchronous pending guard, cancels on navigation, and reports uncertain network outcomes with an explicit retry; the existing idempotent server start recovers the active session.

## Verification

Four initial replica-set/API regressions failed before implementation, then passed. An additional future-start/legacy-cap case passes. Initial browser regressions reproduced page-only active counts, present-count-as-percentage, missing pagination/retry and the wrong QR link. Follow-up regressions cover shrinking totals, delayed reads after sorting, interrupted QR Start recovery, same-frame repeated clicks and navigation cancellation. The interrupted-start case reproduced a raw Network Error after its alert selector was made precise; the friendly uncertainty handling resolves it.

Independent review found no implementation defect and suggested the extra lifecycle cases above; a follow-up review found no actionable issue in the network-error change. The full run passed **118 backend tests**, **6 frontend unit tests** and **48 Chromium checks**. The browser suite includes one actual Next → Express → disposable MongoDB session integration and 47 synthetic intercepted API cases. Typecheck and production build passed; ESLint retained 10 warnings and no errors. Both 390px teacher pages were rendered and visually inspected without page overflow. Hosted CI remains unexecuted.

After that full run, a scheduled-lecture fixture was corrected to match its actual unfrozen DTO. It reproduced misleading historical-gap wording before the copy fix. Fresh typecheck, lint, production build and all **9 focused teacher-page browser checks** then passed. Documentation links (187 local references) and `git diff --check` passed. No backend behavior changed after its full run.

## Limits and rollback

Counts reflect their individual reads, not a transactional snapshot across concurrent Start/Stop/deletion. Stable ordering does not make offset pages immutable during concurrent writes. Live-session indicators are refreshed on reads rather than continuously polled. Weighted report totals and nondeleted management totals have deliberately different scopes, shown in the UI.

There are additional aggregation/session reads; no capacity/query-plan claim follows from functional tests. No indexes are created at startup and no live migration, real student data or deployment was used. The dispatch timeout does not bound an uncached CSRF bootstrap or replace server/DB execution deadlines. Physical devices, wider student-list behavior, print/accessibility, attendance sorting, final indexes/load measurements and institutional release gates remain open.

Roll back server DTO and frontend consumers together. Preserve signed QR/session authorization, roster history and durable attendance/corrections. See the [execution plan](../EXECUTION.md) for remaining acceptance work.
