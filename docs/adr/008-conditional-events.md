# ADR-008: conditional outbox for real consumers, not TTL invalidation alone

Status: Deferred — requires a real durable consumer.

Accountable owner: Consumer-feature owner — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Do not build an outbox/worker solely to invalidate 10–15-second report caches. If M5 introduces durable scheduled digests, incremental insights, notifications or another approved event consumer, compare scheduled bounded reads of committed records with a transactional outbox. “An AI feature exists” alone does not require event infrastructure; the skip planner and read-only ask-box can run on request.

If reliable event delivery is needed, persist the minimal versioned event with the business change in one MongoDB transaction; initial consumers might use `AttendanceMarked`/`AttendanceCorrected`/`LectureChanged`. This adds an event write, not a shared lecture/session scan write. Keep attendance success synchronous and post-commit. Use leased bounded polling, at-least-once delivery, per-consumer deduplication, ordered aggregate versions where required, backoff/jitter, dead-letter alert/replay and evidence of backlog recovery. No token/PII-heavy event bodies, no exactly-once claim. Follow the [transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html). Optional broker adoption needs separate fan-out/backlog evidence.
