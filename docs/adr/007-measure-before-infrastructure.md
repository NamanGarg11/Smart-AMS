# ADR-007: baseline first, infrastructure only at an evidence gate

Status: Approved — evidence gate; infrastructure not approved.

Accountable owner: Technical/SRE lead — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

The baseline is Next.js/CDN public assets, Express replicas, indexed MongoDB replica set and a shared abuse limiter chosen by cost/topology. Compare existing edge/CDN limiting, a bounded Mongo-backed atomic bucket implementation, and Redis before purchasing infrastructure. Test campus NAT, global limits across replicas, limiter outages and cleanup. Per-process maps do not enforce shared limits; do not silently fail open on auth abuse protection.

Run Phase 10 on the simple baseline **before** deciding Phase 11. Record offered/achieved throughput, p95/p99, failure rate, DB work, pool waits, CPU/memory and resource/cost envelope. If the target passes with capacity reserve, close report-cache/outbox/Redis work as “not needed at this milestone,” with evidence. A threshold miss first triggers query/index/payload/pool tuning, not automatic infrastructure addition.

Redis may be selected specifically for measured shared-limiter needs even when report caching is unnecessary. A real durable event consumer, not caching alone, is the outbox trigger. Sharding, brokers, full event sourcing, Kubernetes and microservices remain deferred until they solve a demonstrated constraint.
