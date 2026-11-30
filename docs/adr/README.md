# Architecture decisions

Updated: 2026-11-28. These records describe the plan; approved scope does not mean implemented or measured. Policy-dependent choices stay proposed. [Roadmap/decision log](../../PLAN.md) · [Execution details](../EXECUTION.md) · [Baseline](../BASELINE.md).

| ADR | Topic | Status | Accountable owner |
| --- | --- | --- | --- |
| [001](001-stack-and-deployment.md) | retain the stack and deployment boundaries | Proposed | Technical lead — unassigned |
| [002](002-feature-boundaries.md) | organize by feature with a small shared layer | Proposed | Technical lead — unassigned |
| [003](003-types-and-contracts.md) | enforce types and contracts incrementally | Incremental delivery; full scope open | Feature engineer — unassigned |
| [004](004-attendance-idempotency.md) | Natural-key attendance retry safety | Approved — plan simplification; implementation pending | Backend lead — unassigned |
| [005](005-qr-protocol-and-stop.md) | derived HMAC tokens and an explicit Stop contract | Proposed | Product owner and backend lead — unassigned |
| [006](006-session-design.md) | choose the smallest session design for actual clients | Proposed | Product owner and security/backend lead — unassigned |
| [007](007-measure-before-infrastructure.md) | baseline first, infrastructure only at an evidence gate | Approved — evidence gate; infrastructure not approved | Technical/SRE lead — unassigned |
| [008](008-conditional-events.md) | conditional outbox for real consumers, not TTL invalidation alone | Deferred — requires a real durable consumer | Consumer-feature owner — unassigned |
| [009](009-conditional-cache.md) | optional cache with an explicit freshness budget | Deferred — requires measured read bottleneck | Technical/SRE lead — unassigned |
| [010](010-database-growth.md) | indexed replica set before partitioning | Proposed — indexed baseline; partitioning deferred | Database/technical lead — unassigned |
| [011](011-public-discovery.md) | public SEO/AEO/GEO can proceed independently | Proposed | Frontend lead and content owner — unassigned |
| [012](012-privacy-and-provenance.md) | Privacy and contributor-rights validation checklist | Approved — validation checklist only; legal conclusions unconfirmed | Institutional privacy/legal representative and project owner — unassigned |
| [013](013-teacher-overrides-and-review.md) | teacher overrides and proxy review, with human accountability | Proposed | Teacher product reviewer and backend lead — unassigned |
| [014](014-accessibility-and-rollout.md) | WCAG accessibility and controlled rollout | Proposed | Frontend/accessibility lead — unassigned |
| [015](015-staged-insights.md) | staged AI insights, outside attendance decisions | Proposed | Product/teacher reviewer and feature engineer — unassigned |
