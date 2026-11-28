# ADR-004: authoritative attendance and natural-key retry safety

Status: Implemented for the legacy UUID protocol — [verification](../verification/M1-SCANS.md). HMAC/Stop policy and lifecycle races remain separate pending work.

Accountable owner: Backend lead — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Attendance is authoritative. Retain the unique `(studentId, lectureId)` constraint across repeated QR sessions and manual corrections. After compatible readers derive counts, remove the per-scan session `scannedBy` append and lecture-counter increment. The proposed normal QR path performs authorization/token reads followed by one atomic Attendance insert, without a shared session-guard write. See [MongoDB atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/) and [unique indexes](https://www.mongodb.com/docs/manual/core/index-unique/).

Use that natural key for retries. After authenticating and enforcing the student's current disclosure permissions, an existing authorized record returns `alreadyMarked: true` with the current record. A concurrent insert that loses to the unique constraint reads and returns that same record; it is not a generic 500. A retry after a lost response can recover an existing success even if the submitted QR has since expired, provided its bounded parsed identifiers resolve to that same authorized student/lecture. If no record exists, the request must pass normal session/cohort/token checks before insertion. Client-supplied lecture/session identifiers never grant access or establish a new acceptance.

A different QR/token or request body cannot change an existing record through the mark endpoint. In particular, retries must not overwrite a teacher correction. Return the current corrected record rather than replaying a stale original success snapshot. Keep `markedAt` compatibility and store server validation `acceptedAt`, row `createdAt`, source, QR session and protocol metadata needed for boundary review. Application `createdAt` is not an exact database commit timestamp; [ADR-005](005-qr-protocol-and-stop.md) defines Stop semantics.

Do not add client idempotency keys, key hashes, request fingerprints, embedded response receipts or an extra idempotency index to this baseline. No current consumer requires exact response replay or reservation semantics beyond “one attendance record, return existing result.” Revisit only for a named future operation whose natural key does not supply the needed guarantee.

Verification: lost response then expired-token retry; concurrent same-student scans; another student's identifiers; malformed payload; no existing row with expired/invalid token; already-corrected record; one row under the database unique constraint. Database errors other than a confirmed duplicate key must retain their real error path. Optional future events add their explicitly approved writes without reintroducing a shared lecture/session write.
