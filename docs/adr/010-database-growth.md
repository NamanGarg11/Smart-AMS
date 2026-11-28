# ADR-010: indexed replica set before partitioning

Status: Proposed — indexed baseline; partitioning deferred.

Accountable owner: Database/technical lead — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

One thousand active users does not itself require sharding. Keep compound indexes, bounded owner/cohort/date queries, projections, safe lean reads and a right-sized replica set. Replication supplies availability, not horizontal primary-write scaling. Secondary reporting is opt-in stale-tolerant behavior with lag monitoring.

Measure working-set/index size, examined/returned rows, query/commit latency, primary CPU/IO, connections and projected growth. Archive only under approved retention while preserving history access. Do not split into monthly collections casually. If tuned vertical capacity still misses requirements, prototype partition keys against actual query/write skew and the student/lecture uniqueness rule. MongoDB sharded unique indexes generally need the shard-key prefix; arbitrary date/hashed keys can break that invariant. See [shard-key design](https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/) and [unique-index constraints](https://www.mongodb.com/docs/manual/core/index-unique/). No partition migration is precommitted.
