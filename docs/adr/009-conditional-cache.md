# ADR-009: optional cache with an explicit freshness budget

Status: Deferred — requires measured read bottleneck.

Accountable owner: Technical/SRE lead — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Public HTML/assets may use CDN/static-generation caching independently of Redis. Never cache private responses at a public CDN. Cache expensive report/dashboard aggregates only if Phase 10 identifies repeatable read bottlenecks; an in-process cache is insufficient for consistent cross-replica invalidation but may be an explicitly disposable optimization if its staleness contract suffices.

For any approved shared report cache, key by environment, authenticated owner, canonical filters and DTO version; use 10–15-second downward-jittered TTL with maximum age measured from query start. Coalesce fills, bound cardinality/size/timeouts and handle stale-fill races. TTL is the baseline staleness guarantee; simple post-commit best-effort invalidation may improve it. Immediate read-your-write confirmation/roster/history remains an authoritative read. No outbox is required for this bounded-staleness cache alone.

Cache loss can fall back to bounded admitted DB reads; it must not cause a stampede. Limiter protection follows its own explicit outage policy. Never use ordinary cached positives for session revocation, resource permissions, QR validity, uniqueness or final attendance acceptance. Separate disposable eviction pressure from security-limiter state if Redis is shared. Measure hit ratio, cache age, evictions, DB relief and total cost before retaining the optimization. See [cache-aside trade-offs](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside).
