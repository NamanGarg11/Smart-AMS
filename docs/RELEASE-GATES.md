# Release acceptance and operational handoff

Project owner: Naman Garg. This is a review checklist, not a release approval.
Local synthetic verification cannot establish production capacity, legal
compliance, contributor rights or manual accessibility conformance.

| Gate | Evidence needed | Current authority or limitation |
| --- | --- | --- |
| Functional/security verification | Fresh API/web/contract/type/lint/build/browser results for the exact artifact; owner/cohort denial, atomic writes/audits and session/CSRF/revocation | Engineering verification recorded per slice in `docs/verification/`; final aggregate results must name the commit |
| Capacity | 1,000 active users for 60 minutes, declared mix, 15-minute 200-RPS interval, 20×50 burst, class sizes/boundaries, failure/recovery, durable reconciliation | Local fixed profiles are diagnostic; repeat on approved topology with managed database and ingress |
| Infrastructure | Provider, budget, domain, actual ingress/proxy CIDRs, sizing, connection budget, TLS and secrets storage | Not supplied; no purchase or production deployment implied |
| Database migration | Read-only actual-data audit, write-paused backup/restore rehearsal, explicit index migration/backfill, reviewed rollback | Synthetic migrations are not actual-database authorization or evidence |
| Recovery | Provider backup/PITR, agreed and measured RPO/RTO, rolling API loss, readiness/drain, database failover | Local logical recovery is distinct from provider recovery |
| Privacy | Named institutional reviewer; ages/purposes/basis/notices; approved rights, retention/holds, processors and incident procedure | Missing institutional facts/approvals; use synthetic records |
| Provenance | Contributor/source/asset inventory, actual permission/license evidence and required notices | Resetting Git history does not transfer copyright; public ownership claims require evidence |
| Accessibility | Automated results plus manual keyboard, screen reader, zoom, timing/accommodation and actual camera/device review | Automated axe checks are partial evidence, not WCAG conformance |
| Public discovery | Approved identity/domain/copy, production crawl/canonicals/social rendering and field vitals | No indexing/ranking or AI-citation guarantee; no private data in discovery |
| Rollout | Named operator/deputy, cohort flag policy, observable rejection/latency/audit metrics, alert routing, rollback/removal review | Project owner is known; institutional/SRE assignees must be named |
| Optional infrastructure/AI | Measured bottleneck or approved consumer; provider/data/cost/eval review for each AI stage | Redis, cache, outbox, partitioning and model-backed insights remain conditional |

## Deployment and rollback checklist

1. Record the exact commit/artifact, configuration digest without secrets,
   operator, date, approved cohort and rollback artifact. Retain secure sessions,
   CSRF and signed QR policies during rollback.
2. Validate environment examples against the selected deployment. Confirm same
   origin routing, HTTPS cookie behavior, bounded `TRUST_PROXY`, database replica
   set, MongoDB 5.0+ server/feature compatibility for snapshot report reads, and
   total connection pools including rolling replacements. The local tests use
   MongoDB 8.2.6; they do not verify an existing managed deployment's version.
3. Back up, restore to an isolated staging target, audit real data and apply only
   the reviewed explicit migrations. Do not run destructive `syncIndexes` at
   application startup or fabricate missing historical enrollment/Stop times.
4. Exercise readiness false while draining, bounded shutdown, one API loss and
   managed database failure. Reconcile durable records for uncertain requests.
5. Start with the approved server-enforced cohort and default-off optional
   features. Observe latency, honest QR rejection, overload, auth failures,
   correction conflicts, audit equality and resource/pool headroom.
6. If the canary fails, drain/roll back the compatible artifact or disable only
   the affected optional feature. Preserve accepted attendance, correction audits
   and pending data obligations. Never restore a backup over new valid writes
   without an approved reconciliation plan.
7. Record the result and explicit approvals. Leave unresolved gates open and
   assign an owner/date; do not replace missing facts with a passing local test.

See [privacy operations](PRIVACY-OPERATIONS.md), [execution roadmap](EXECUTION.md),
[architecture decisions](adr/README.md) and [local capacity profiles](performance/SUSTAINED.md).
