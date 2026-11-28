# ADR-001: retain the stack and deployment boundaries

Status: Proposed.

Accountable owner: Technical lead — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Keep the two existing application directories initially. Separate Express app composition from process startup. Scale API replicas behind a load balancer only after two-replica tests pass. MongoDB holds durable shared state; correctness cannot depend on one process's memory or a browser timer.

Do not combine a framework upgrade, directory move, schema migration and behavior fix in the same change. Reassess supported dependency releases in Phase 0, apply necessary security patches early, and isolate major upgrades.
