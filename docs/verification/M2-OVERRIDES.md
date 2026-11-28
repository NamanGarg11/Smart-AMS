# M2: audited teacher marking and corrections

Date: 2026-11-28. Implements the approved teacher-assisted/no-phone workflow and record corrections. Full M1/M2 release acceptance and M3 authentication remain separate work.

## Contract and guarantees

An owner teacher may `PUT /api/attendance/lecture/:lectureId/student/:studentId/override` with exactly `status` (present/late/absent), a factual 3–1000-character `reason`, and `expectedRevision`. Use null only when the reviewed roster has no Attendance row; use the returned revision (zero for a legacy row) for an existing record. A stale version or concurrent first mark returns 409 and requires reload/review. The actor and request ID come from the server, never the request body.

The lecture must be active or completed, non-deleted, with a frozen eligible roster. Scheduled/cancelled/legacy unsnapshotted lectures are not editable; a current class transfer does not rewrite frozen eligibility. Corrections serialize with lecture lifecycle/deletion through a lecture write inside the transaction. Normal QR scans keep their single-insert path.

The correction and append-only audit entry commit together on a replica set. Audit insertion failure rolls back the attendance change and revision. Every entry records the attendance/lecture/student identifiers, authenticated actor, reason, request ID, timestamp and before/after status/version. New manual rows use `TEACHER_OVERRIDE` and have no fabricated QR ID or validation timestamp. Changes to scanned rows retain source/QR IDs/protocol/acceptedAt/slot evidence and record lastCorrectedAt/by separately. Audit reasons are owner-only; students see their current result and a teacher-updated indicator, not private reasons or other students' records. Reports and the planner read current corrected values.

`GET /api/attendance/lecture/:lectureId/student/:studentId/audit` is bounded/paginated and owner-only. There is no API to edit/delete audits. Runtime database privileges must also deny update/delete on `attendanceaudits`; this application contract is not tamper-proof protection against a database administrator. The explicit index migration adds the owner audit-history index; no live migration was performed.

## UI and rollout

`ATTENDANCE_OVERRIDES_ENABLED=false` is the default. Set true on the server only when deliberately enabling the workflow. The roster response advertises edit availability; the frontend flag never grants permission. Hiding editing blocks writes without deleting corrections or disabling authorized audit reads.

The owner roster offers labelled edit/history actions, explicit status/reason fields, a review step and confirmation. Conflicts or uncertain save responses preserve the reason and require a reload before another save; mutations are not automatically replayed. The UI preserves keyboard focus, restores the trigger on close/save, displays timing-review notes and offers bounded audit-history navigation. Student history identifies teacher updates and directs disputes to the lecture teacher. Audit reasons should omit unrelated personal/medical details.

## Verification

Original override regressions failed against the missing API; the implemented backend passed **93 tests, 0 failures**. This includes 13 correction tests covering ownership/student denial, frozen membership, invalid fields/reasons/versions, same-version races, concurrent first marks, preserved scan evidence, legacy missing revisions, correction/audit rollback, bounded audit reads, flag hiding, invalid lecture lifecycle and deletion racing corrections. Independent backend review found no concrete blocker and reran 12 focused cases; the deletion-race case was added afterward and passed locally.

The full Chromium suite passed **11 checks**, including first no-phone marking, review/confirm, conflict reload with reason retention, hidden-edit/readable-audit behaviour and the affected student's corrected result. The teacher workflow also passed a focused keyboard activation/focus/confirmation check. Production build, typecheck and 2 frontend unit tests passed; lint passed with existing warnings. Local diff/document-link checks passed. Browser API interception uses synthetic fixtures; real backend transaction coverage comes from disposable replica-set HTTP tests. No camera-hardware, load, production deployment or live-data claim follows.

Next: replace legacy JWT/localStorage authentication with selected revocable browser sessions + CSRF. Dependency remediation, wider accessibility/camera coverage, shared protection/capacity/recovery gates and external institutional approvals remain open.
