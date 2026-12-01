# ADR-013: teacher overrides and proxy review, with human accountability

Status: Owner-scoped audited teacher overrides implemented behind a server flag ([verification](../verification/M2-OVERRIDES.md)); later proxy/anomaly review remains proposed.

Accountable owner: Teacher product reviewer and backend lead — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-12-01.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

A pasted six-second QR is not an adequate accommodation for a dead phone/no camera. Add an owner-teacher manual override for a student in the lecture's eligible roster. Require explicit status/reason and authenticated actor; optimistic record versioning prevents overwriting a concurrent correction. Store an append-only audit entry with before/after, actor, reason, time and request ID in the same transaction as the correction. Deny foreign lecture/student edits and protect audit reads. Never manufacture a QR session ID to satisfy the old required schema: model QR vs teacher-override source explicitly, with source-specific required fields. Corrections preserve one student/lecture record and make the corrected result visible to the affected student.

The [bounded correction-ID fix](../verification/CORRECTION-ID-NORMALIZATION.md) compares frozen-roster student ObjectId values across uppercase, lowercase and mixed-case path spellings while preserving ownership, frozen eligibility, reviewed revisions and atomic audit policy.

Teach users that QR photos/tokens can be forwarded. Initial policy: teacher reviews questionable attendance and provides correction/appeal, with no automatic sanction. Suggested anomaly signals are not proof. Shared campus IPs/devices, accessibility assistance and clustered class scanning are common legitimate patterns. Do not fingerprint students or persist cross-student device links until the purpose, proportionality, age and retention review approves it. A pseudonymous browser signal is spoofable and optional; missing it cannot deny attendance. M5 can add review suggestions, never an automated attendance decision.
