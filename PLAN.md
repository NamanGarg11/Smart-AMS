# Smart Attendance modernization roadmap

Updated: 2026-11-28. Implementation resumed; initial M0/M1 fixes and the single-insert scan follow-up are recorded below. The full M1 milestone, release and capacity target remain uncompleted.

## Goals and boundaries

Preserve existing attendance workflows, routes and recognizable UI while fixing security/correctness and improving maintainability. Target **1,000 concurrent active users** and a realistic **20 sessions × 50 students** class-start burst. A single 1,000-seat session is stress evidence, not the classroom release gate. See the [baseline feature/API inventory](docs/BASELINE.md) and [capacity test details](docs/EXECUTION.md#phase-10--baseline-capacity-and-infrastructure-decision-m4-entry).

Keep Next.js, Express and MongoDB initially. No automatic attendance penalties, biometrics, implicit institution-wide role, speculative microservices or precommitted Redis/outbox/partitioning. QR grace/Stop policy and the session model await the decisions below. New teacher overrides and staged insights are explicit additions, separated from the refactor.

Use [15 focused ADRs](docs/adr/README.md) for architecture and [sequential execution phases](docs/EXECUTION.md) for implementation, verification and rollback. The [privacy/provenance ADR](docs/adr/012-privacy-and-provenance.md) is a counsel/project-owner checklist, not a legal determination.

## Milestones and ownership

Every effort range is **unvalidated until Phase 1 baseline work finishes**. Person-days include focused implementation/review/tests, not waiting for policy decisions, procurement or counsel. Roles below are proposed accountability; they are not staffing commitments. Naman Garg is the proposed project decision owner based on the configured Git identity and must confirm that responsibility. Other real assignees are unassigned rather than invented.

| Milestone | Outcome | Proposed accountable owner / real assignee | Unvalidated effort and dependency |
| --- | --- | --- | --- |
| M0 | Seven decisions, actual owners, environment/privacy/provenance inventory | Project owner: Naman Garg, confirmation pending; institution/counsel: unassigned | 2–4 engineering days plus external decisions |
| M1 | Test/replica-set harness, P0 fixes, scan/lifecycle correctness | Backend lead + QA/frontend support; names unassigned | **12–20 days**; QR policy blocks protocol change, not immediate P0 fixes |
| M2 | Accurate reports and audited teacher accommodation | Backend/frontend engineer + teacher reviewer; names unassigned | 4–6 days reports + 3–5 override; agreed attendance rules |
| AI-1 | Deterministic “Can I skip?” planner **immediately after the M2 reports slice, before overrides** | Feature engineer + teacher reviewer; names unassigned | 2–3 days; correct reports only, no LLM/provider prerequisite |
| M3 | Selected auth/session cutover | Security/backend + frontend engineer; names unassigned | 3–5 days opaque sessions or 7–10 JWT option; client/topology answer |
| M4 | Baseline capacity, only justified scaling, recovery/release evidence | Technical/SRE + QA lead; names unassigned | 3–5 baseline/recovery; 2–6 extra only if justified |
| Parallel | Public SEO/AEO/GEO, accessibility, controlled rollout | Frontend/content/accessibility owner; names unassigned | 2–4 SEO + 2–4 accessibility/rollout; can overlap M1 |
| Incremental | Types/modules/route cleanup inside touched slices | Engineer owning each slice; names unassigned | 3–6 across milestones, not a rewrite prerequisite |
| Later insights | AI-2 ask-data → AI-3 explainable trends → optional digest/import → **AI-4 proxy review last** | Product/teacher + feature/privacy reviewers; names unassigned | 4–7 / 3–5 / 2–4 digest or 4–7 import / 3–6 proxy; separate data/eval gates |

## Decision log

Status meanings: **Approved** = scope/direction explicitly requested, not implemented; **Proposed** = needs the named decision-maker's answer; **Measured** = evidence exists for that specific fact; **Deferred** = no implementation without its trigger. Update status only with linked evidence, decision-maker and date.

| Item | Status | Decision or next evidence | Accountable owner |
| --- | --- | --- | --- |
| Preserve features; fix P0; start M0/M1 | Approved | Proceed on independent first tasks; no policy changes implied | Project owner; implementation lead unassigned |
| 1,000 users / 20×50 burst | Approved | Release target; measurements not yet established | Technical/SRE lead unassigned |
| Natural-key duplicate handling | Measured | Implemented single-insert scans, authorized current-record replay and derived lecture/QR counts; legacy UUID token policy retained ([evidence](docs/verification/M1-SCANS.md), [ADR-004](docs/adr/004-attendance-idempotency.md)) | Initial implementation: Codex; ongoing human assignee unassigned |
| Original source/Git baseline | Measured | Prior inspection/reset verified 120 unchanged tracked source files; historical fact, not current test result ([baseline](docs/BASELINE.md)) | Prior inspection evidence; project owner review |
| Initial M1 regression/build checks | Measured | 11 backend + 2 frontend tests pass; type/lint/build pass with warnings ([evidence](docs/verification/M1-INITIAL.md)); full M1/load not complete | Initial implementation: Codex; ongoing human assignee unassigned |
| HMAC token protocol | Proposed | Technical direction; grace and Stop contract require Q2 | Product owner + backend lead unassigned |
| Browser session vs JWT | Proposed | Resolve Q1 before auth cutover | Project owner; security lead unassigned |
| Teacher/attendance/launch policies | Proposed | Resolve Q3–Q5 below | Project/institution owner unassigned |
| Privacy and contributor rights | Proposed | Counsel/institution and contributor evidence, not an agent legal conclusion | Institution/counsel + project owner unassigned |
| Optional cache/Redis/events | Deferred | Phase 10 bottleneck or real durable consumer, compare cheaper shared limiters | Technical/SRE lead unassigned |
| Database partitioning/services | Deferred | Measured tuned capacity/growth limit and separate migration design | Technical/database lead unassigned |
| AI-1 after reports | Approved | Deterministic feature, separate from later provider-backed AI | Feature/product reviewer unassigned |
| Later AI/proxy signals | Proposed | Per-stage privacy, value and eval review; proxy last, no automatic penalty | Teacher/product/privacy reviewers unassigned |

## Seven unanswered decisions

No response has been recorded. Suggested defaults are not approvals. These block only dependent work; stop/logging/ownership/update-allowlist fixes and baseline setup can proceed.

| ID | Answer needed | Proposed default / effect | Required decision-maker |
| --- | --- | --- | --- |
| Q1 | Browser-only launch or mobile/third-party clients? | Browser-only opaque HttpOnly session+CSRF; otherwise JWT/access-refresh | Project owner |
| Q2 | QR grace and Stop ordering? | Six-second rotation, current+previous slots, server-validation acceptance and audited boundary; strict alternative has a throughput cost | Project owner + teacher reviewer |
| Q3 | Teacher signup and invitation issuer? | Invite-only, own-lecture scope; name invite issuer without inventing an admin role | Institution/project owner |
| Q4 | Attendance/timezone/cohort/deletion/reopening policy? | Asia/Kolkata; completed/non-cancelled denominator; present+late; cohort frozen at start; preserve deleted history; no student live tokens; reopening undecided | Institution/teacher owner |
| Q5 | Hosting, monthly budget, product name/domain? | Same-origin `/api`, tested replicas and replica set; no speculative infrastructure spend/URL | Project owner |
| Q6 | Under-18 users and accountable data/privacy representative? | Synthetic data until institution confirms purpose/basis, age, notices, retention, rights and incident obligations | Institution + counsel/privacy representative |
| Q7 | Permission/license evidence from original contributors? | Confirm redistribution/rebranding rights and required notices before publication | Project owner + contributors |

## First 10 tasks

These statuses describe work already in this checkout; do not repeat completed tasks. M1 as a whole remains incomplete.

| Task | Status | Evidence / remaining work |
| --- | --- | --- |
| 1. Record Q1–Q7 and real owners | Open | [Decision log](#seven-unanswered-decisions); no policy answers or institutional privacy owner have been confirmed. Independent implementation continues. |
| 2. Install both lockfiles and record environment | Done | [Initial setup evidence](docs/verification/M1-INITIAL.md#verification): Node 22.23.5/npm 12.2.2, clean installs and env examples. |
| 3. Capture frontend type/lint/build baseline | Done | [Baseline and enforced checks](docs/verification/M1-INITIAL.md#verification). |
| 4. Add replica-set/API harness and owner/cohort fixtures | Done for initial harness | [Initial security fixtures](docs/verification/M1-INITIAL.md#verification) and [scan/cohort/race fixtures](docs/verification/M1-SCANS.md#verification). Full API characterization and browser smoke coverage remain open in Phase 1. |
| 5. Redact secret logs and validation echoes with regressions | Done for initial slice | [Initial delivered fixes and regressions](docs/verification/M1-INITIAL.md#delivered). Broader request-ID/error work remains in Phase 2. |
| 6. Enforce QR refresh/status ownership with regressions | Done | [Initial owner/orphan tests](docs/verification/M1-INITIAL.md#delivered). |
| 7. Allowlist lecture updates with protected-field tests | Done | [Initial update tests](docs/verification/M1-INITIAL.md#delivered). |
| 8. Fix missing Lecture import and transactional Stop | Done | [Stop and rollback tests](docs/verification/M1-INITIAL.md#delivered). Replica-set deployment prerequisite remains; strict concurrent Stop ordering awaits Q2. |
| 9. Fix frontend errors and remove build-ignore flags | Done | [Enforced frontend build](docs/verification/M1-INITIAL.md#verification); existing warnings remain recorded. |
| 10. Record evidence and revalidate estimates | Partial | [Initial evidence](docs/verification/M1-INITIAL.md) and [scan follow-up](docs/verification/M1-SCANS.md). Estimates remain unvalidated until broader characterization/load work; no further planning round. |

The old attendance partial-write path was still live in the initial tranche. The [follow-up](docs/verification/M1-SCANS.md) now replaces it with one Attendance insert, current-record retries and derived read counts. HMAC rotation, grace/Stop ordering, start/stop race handling and the remainder of M1 are **not** complete. Configurable CORS, bounded proxy trust and the runnable read-only database audit are also delivered in that follow-up. Next: record Q4 before the M2 reports slice, then implement the deterministic planner; do not guess denominator/cohort/timezone rules.

## Completion and handoff

M1 evidence must distinguish a unit/component test from real replica-set/API/browser verification. Core release additionally needs accurate reports, selected revocable auth, teacher accommodation/accessibility, required capacity and recovery evidence, institution-confirmed privacy obligations and publication rights. Optional infrastructure and AI remain off unless their own gates pass. No speed, legal compliance, copyright ownership, rankings or AI-citation guarantee follows from this roadmap.

Progress belongs in the decision log and concrete verification records. [Execution details](docs/EXECUTION.md) retain the original tests, migrations and rollback instructions; the [ADR index](docs/adr/README.md) is the architecture reference. Stop revising the plan after this pass and execute the unblocked work.
