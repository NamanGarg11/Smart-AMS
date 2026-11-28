# Initial M0/M1 implementation evidence

Follow-up: [single-insert scans, CORS/proxy and read-only audit](M1-SCANS.md) supersede the corresponding open items below. This file retains the original tranche evidence.

Date: 2026-11-28. This is an initial tranche, not completion of the 12–20-day M1 milestone. See [the roadmap](../../PLAN.md), [execution phases](../EXECUTION.md), and [original findings](../BASELINE.md).

## Delivered

- Split the roadmap into an 80-line plan, 15 ADRs, baseline inventory and sequential execution phases. Added explicit decision states/owners, unvalidated estimates, institution-confirmed privacy checklist and the early deterministic planner sequence.
- Installed both original lockfiles. Added `mongodb-memory-server-core` as a backend development dependency for a real disposable replica-set/API harness; frontend dependencies were not upgraded.
- Removed auth credential/claims/identity debug logs and rejected validation-value echoes.
- Enforced session ownership before teacher QR refresh/status; orphaned lecture references now produce a safe 404 without token disclosure or mutation.
- Rejected protected lecture update fields and constrained the final update by owner and mutable lifecycle state.
- Fixed the missing `Lecture` import and made Stop's session/lecture updates transactional, including rollback on lecture-update failure. This requires a replica-set application database.
- Removed both frontend build-ignore flags. Repaired the existing explicit-any, JSX escaping and unsupported button-prop failures; added typed request inputs, unknown-error narrowing and the documented scanner array/rawValue adapter. This does not implement a new auth or QR-token policy.
- Added setup/environment examples and runnable check commands.

## Verification

Environment: Node 22.23.5, npm 12.2.2, temporary MongoDB 8.2.6 replica set. Local listeners/downloads and production-build workers/font fetching required execution outside the restricted sandbox. Failed overlapping installs were replaced by clean installs, not treated as valid dependency state.

| Check | Observed result |
| --- | --- |
| Backend regressions before production changes | 3 passed, 8 failed; reproduced owner checks, mass assignment, Stop/import/rollback, credential logging and password echo defects. Initial fixture/setup failures were corrected before recording this baseline. |
| Backend `npm test` after fixes | 11 passed, 0 failed against real MongoDB and Express routes. |
| Frontend initial `tsc --noEmit` | Failed on unsupported register-button `isLoading` prop. |
| Frontend initial `npm run lint` | 40 errors, 31 warnings. |
| Frontend `npm run typecheck` after fixes | Exit 0. |
| Frontend `npm run lint` after fixes | Exit 0; 0 errors, 25 remaining warnings. |
| Frontend `npm test` | 2 passed, 0 failed; new error handling first failed its expected-value tests, then passed. |
| Frontend `npm run build` | Exit 0; production compilation, enforced lint/type checks and all 15 static pages completed. |
| Document review | 92 local links/anchors verified after the final restructuring; phases run sequentially 0–14. |

Remaining warnings include unused imports/variables, existing hook dependency warnings, a QR-image optimization warning, existing duplicate Mongoose index declarations, and Node's module-type warning for the lightweight frontend TypeScript test import. No lint/type rule was disabled to hide them. Test coverage is limited to the listed regression paths and error utility; all ~20 endpoints, full browser journeys, camera hardware and concurrency/load tests remain future work.

## Open work and decisions

All seven policy groups and actual delivery assignees remain unanswered/unassigned. No HMAC/grace/Stop-policy redesign, opaque-session/JWT cutover, natural-key attendance replay, reports rewrite, manual overrides, AI feature, cache/worker, DPDP determination, or 1,000-user validation is implemented in this tranche. Original attendance marking still has its independently written records/counters; M1 is not complete.

The stop transaction is a correctness fix for two-record completion, not strict ordering against concurrent attendance marking. Do not infer the proposed Stop policy has been selected. M1 estimates remain unvalidated until the broader Phase 1 characterization work is complete.
