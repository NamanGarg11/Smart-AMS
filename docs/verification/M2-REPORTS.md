# M2 report API slice

Date: 2026-11-28. The report API now implements the approved Q4 arithmetic; full M2, frontend report presentation and teacher overrides are not complete.

## Report contract

Student statistics count only completed, non-cancelled lectures with a frozen roster containing the authenticated student. Soft-deleted completed lectures remain in that history. Missing attendance and explicit absent rows both count as absent; present plus late count as attended. `presentClasses` remains the count of present rows, `lateClasses` the late count, and `attendedClasses` their sum. Statistics cover the full filtered scope regardless of the requested history page.

Observed history rows, including legacy and orphaned records, remain visible. History is sorted stably by lecture date and row ID, with markedAt as the orphan date fallback; it is not itself the completed-lecture denominator. `coverage` identifies the known-frozen-roster scope, legacy records, orphaned records and unsnapshotted lectures in the student's current cohort. The latter is a warning, not a reconstruction of historical eligibility. Historical enrollment is never inferred from today's class roster. A missing legacy denominator cannot be made accurate by counting only successful scans.

Teacher student-history reads are restricted to the teacher's own lecture records and denominators. The teacher report includes completed lectures only, preserves soft-deleted history, counts eligible roster opportunities, reports distinct eligible students, and computes a weighted attended/opportunity percentage. Filtering happens before pagination; report summaries cover every filtered lecture. Legacy lectures without a snapshot return null total/absent/percentage and explicit coverage. Owner lecture rosters use frozen student details even if accounts change class or are deleted; legacy rosters list only observed rows with an unknown denominator.

Pagination is limited to 100 rows, positive whole-number pages, stable sorting and a bounded maximum page. Text filters are bounded, case-insensitive literal strings. Date-only filters use inclusive Asia/Kolkata days against lecture date (markedAt only for orphans), with a maximum 366-day span when both bounds are supplied. Malformed calendar dates, resource IDs, pagination and operator-shaped text are rejected. Report responses are private `no-store` JSON and omit IP/user-agent, secrets and entire roster objects from student history.

## Boundary evidence and indexes

New QR inserts record `writePreparedAt` and `validationDelayMs` in a pre-save hook. Validation older than two seconds or from the future is rejected before insert; a failed stale request asks for a fresh scan. This bounds application preparation, not database commit duration. Existing records are never overwritten or deleted by this check.

Owner roster rows include advisory `boundaryReview` states. Preparation/createdAt delay over two seconds or validation within one second of/after retained session termination requires review; missing evidence is explicitly unavailable. The one-second interval is a conservative clock-skew review budget, not extra token grace or proof of cross-replica ordering. `npm run audit:boundaries` is a native-driver, read-only streaming audit returning only inspected/clear/review/unavailable counts (exit 2 for review/unavailable, 1 for failure). It prints no row IDs or student fields and never changes attendance status. Application createdAt remains an application timestamp, not an exact database commit timestamp.

The existing explicit migration adds named roster/student/status/date, teacher/status/date and lecture/status read indexes. Run its dry-run first, keep writes paused for application, resolve audit findings and inspect actual indexes afterward. The disposable fixture changed the frozen-roster query plan from COLLSCAN to IXSCAN and returned the same one-row result; this is query-plan evidence, not a load/capacity measurement. Rollback can leave additive read indexes and metadata intact; retain history/evidence and do not restore hard deletion or incorrect report arithmetic.

## Verification

The initial 11 report regressions failed before production changes, then passed. Additional regressions reproduced percentage half-rounding, missing read indexes and a delayed-createdAt boundary case before their fixes. Final full backend suite: **73 passed, 0 failed**. It covers explicit absent/missing rows, late, pagination/filter scope, Asia/Kolkata midnight boundaries, teacher isolation, deleted/moved accounts/history, unknown rosters/orphans, weighted summaries, malformed inputs, boundary flags and stale validation. The existing scan/lifecycle regressions also pass, including the one-insert guarantee.

The attempted independent reviewer could not run because its usage limit was reached. No independent approval is claimed for this slice; local source review and actual replica-set/HTTP verification were completed. No frontend page changes or dependency upgrades were made. `git diff --check` and documentation-link checks passed. No real data, deployment or live migration was used.

Next: present coverage/late/null percentages accurately in the student/teacher UI and implement the deterministic planner using this report contract. Full browser journeys, teacher override/audit, auth cutover, dependency remediation and capacity/recovery gates remain open.
