# Smart Attendance modernization roadmap

Updated: 2026-11-30. Implementation resumed; completed bounded slices are recorded below. The full M1 milestone, release and capacity target remain uncompleted.

## Goals and boundaries

Preserve existing attendance workflows, routes and recognizable UI while fixing security/correctness and improving maintainability. Target **1,000 concurrent active users** and a realistic **20 sessions × 50 students** class-start burst. A single 1,000-seat session is stress evidence, not the classroom release gate. See the [baseline feature/API inventory](docs/BASELINE.md) and [capacity test details](docs/EXECUTION.md#phase-10--baseline-capacity-and-infrastructure-decision-m4-entry).

Keep Next.js, Express and MongoDB initially. No automatic attendance penalties, biometrics, implicit institution-wide role, speculative microservices or precommitted Redis/outbox/partitioning. The approved QR grace/Stop policy and browser session model are implemented in the evidence-linked slices below; deployment and wider release gates remain open. New teacher overrides and staged insights are explicit additions, separated from the refactor.

Use [15 focused ADRs](docs/adr/README.md) for architecture and [sequential execution phases](docs/EXECUTION.md) for implementation, verification and rollback. The [privacy/provenance ADR](docs/adr/012-privacy-and-provenance.md) is a counsel/project-owner checklist, not a legal determination.

## Milestones and ownership

Every effort range is **unvalidated until Phase 1 baseline work finishes**. Person-days include focused implementation/review/tests, not waiting for policy decisions, procurement or counsel. Roles below are proposed accountability; they are not staffing commitments. Naman Garg is the project decision owner, confirmed when the user approved the recommended answers on 2026-11-28. Other real assignees are unassigned rather than invented.

| Milestone | Outcome | Proposed accountable owner / real assignee | Unvalidated effort and dependency |
| --- | --- | --- | --- |
| M0 | Seven decisions, actual owners, environment/privacy/provenance inventory | Project owner: Naman Garg; institution/counsel: unassigned | 2–4 engineering days plus external decisions |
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
| Student live-token retrieval | Measured | Approved Q4 restriction implemented: legacy student token-fetch endpoint consistently denies access; teacher owner access and scanning remain available ([evidence](docs/verification/M1-TOKEN-ACCESS.md)) | Initial implementation: Codex; ongoing human assignee unassigned |
| Signed QR and roster/lifecycle foundation | Measured | HMAC slots, pinned key rotation, transactional idempotent lifecycle, durable terminal evidence, frozen roster and soft deletion implemented; boundary review/report work remains ([evidence](docs/verification/M1-QR.md)) | Initial implementation: Codex; ongoing human assignee unassigned |
| Q4 report API and boundary review | Measured | Frozen-roster denominators, present+late, scoped/filtered pagination, explicit legacy coverage and advisory boundary audit implemented; UI and full M2 remain open ([evidence](docs/verification/M2-REPORTS.md)) | Initial implementation: Codex; ongoing human assignee unassigned |
| AI-1 deterministic planner | Measured | Authenticated exact arithmetic, hypothetical scenarios, coverage refusal and dashboard UI implemented; report coverage/pagination presentation and Chromium smoke checks also delivered ([evidence](docs/verification/AI1-PLANNER.md)) | Initial implementation: Codex; ongoing human assignee unassigned |
| Audited teacher accommodation | Measured | Owner-only manual marking/corrections, frozen-roster scope, version conflicts, atomic append-only audit, server flag and teacher/student UI implemented ([evidence](docs/verification/M2-OVERRIDES.md)) | Initial implementation: Codex; ongoing human assignee unassigned |
| Original source/Git baseline | Measured | Prior inspection/reset verified 120 unchanged tracked source files; historical fact, not current test result ([baseline](docs/BASELINE.md)) | Prior inspection evidence; project owner review |
| Initial M1 regression/build checks | Measured | 11 backend + 2 frontend tests pass; type/lint/build pass with warnings ([evidence](docs/verification/M1-INITIAL.md)); full M1/load not complete | Initial implementation: Codex; ongoing human assignee unassigned |
| HMAC token protocol | Measured | Signed slots, pinned keys, retained lifecycle evidence and advisory boundary audit implemented under the approved policy ([QR evidence](docs/verification/M1-QR.md), [report evidence](docs/verification/M2-REPORTS.md)); remaining M1 gates stay open | Project owner: Naman Garg; backend assignee unassigned |
| Browser session vs JWT | Measured | Browser-only opaque HttpOnly sessions + CSRF, durable revocation, own-session management and same-origin frontend cutover implemented ([verification](docs/verification/M3-SESSIONS.md)); deployment pending | Project owner: Naman Garg; security assignee unassigned |
| Dependency remediation | Measured | Compatible dependency updates, scoped Next/PostCSS override and CI high/critical audit gates ([verification](docs/verification/M1-DEPENDENCIES.md)); full M1 remains open | Project owner: Naman Garg; maintenance assignee unassigned |
| QR display reliability | Measured | Expiry/active-state DTOs, serialized refresh, stale-image hiding, cancellation and visible retries ([verification](docs/verification/M1-QR-DISPLAY.md)); wider mobile timing coverage remains open | Project owner: Naman Garg; frontend assignee unassigned |
| Camera/manual scanner reliability | Measured | Shared submission guard, visible feedback/retry, cancelled navigation and per-run camera callbacks ([verification](docs/verification/M1-SCANNER.md)); physical-device and wider accessibility checks remain open | Project owner: Naman Garg; frontend assignee unassigned |
| Attendance CSV follow-up | Measured | Quoted/escaped full-roster CSV, spreadsheet formula prefixes, nullable legacy cells and explicit IST timestamps ([verification](docs/verification/M2-CSV.md)); print/spreadsheet-application review remains open | Project owner: Naman Garg; frontend assignee unassigned |
| Teacher dashboard and lecture list | Measured | Full-filter totals/live-session counts, eligible roster-derived row rates, weighted completed-roster average, stable server paging/sorting, session-ID navigation and read/start recovery ([verification](docs/verification/M2-TEACHER-READS.md)); attendance-sort and print/accessibility acceptance remain open | Project owner: Naman Garg; frontend assignee unassigned |
| Student dashboard and lecture list | Measured | India-day queries/defaults, scoped bounded server pagination, stale-read cancellation, accurate preview/report totals and explicit outage/retry states ([verification](docs/verification/M2-STUDENT-READS.md)); wider accessibility and release acceptance remain open | Project owner: Naman Garg; frontend assignee unassigned |
| Client request and CSRF deadlines | Measured | Shared bounded preparation/HTTP budgets, per-caller cancellation and no late mutation dispatch or automatic replay ([verification](docs/verification/M1-CLIENT-DEADLINES.md)); server/DB handler deadlines and broader shared abuse limits remain open | Project owner: Naman Garg; security/frontend assignee unassigned |
| Repository organization | Measured | CPMS-style `apps/api` and `apps/web`, source/test separation, root commands, centralized ignores and removal of unused scaffolding/dependencies ([verification](docs/verification/REPO-STRUCTURE.md), [structure](docs/STRUCTURE.md)); later service extraction and full milestones remain open | Project owner: Naman Garg; maintenance assignee unassigned |
| Database wait and execution bounds | Measured | Finite pool/socket waits, supported query/aggregation and commit-command execution limits, rejected deprecated URI options and MongoDB driver 6.22 ([verification](docs/verification/M1-DATABASE-BOUNDS.md)); total request/transaction budgets and broader shared limiting remain open | Project owner: Naman Garg; backend assignee unassigned |
| Bounded transaction retry orchestration | Measured | All six application transaction callers use finite callback/commit retry limits and cooperative monotonic budget checks; uncertain commits never replay the callback ([verification](docs/verification/M1-TRANSACTION-BUDGETS.md)); absolute HTTP deadlines and late-operation fencing remain open | Project owner: Naman Garg; backend assignee unassigned |
| Shared authenticated request limits | Measured | Mongo-backed per-account scan/QR/read/write quotas, independent campus users, safe 429/503 and security-action exemptions ([verification](docs/verification/M1-REQUEST-LIMITS.md)); [bootstrap admission is delivered separately](docs/verification/M1-BOOTSTRAP-LIMITS.md), while edge protection, capacity tuning and in-flight operation limits remain open | Project owner: Naman Garg; backend assignee unassigned |
| API response budget and late-operation fences | Measured | Eight-second default response timer, safe 504/disconnect handling and guarded subsequent model/transaction dispatch ([verification](docs/verification/M1-REQUEST-BUDGET.md)); in-flight cancellation, production timing/capacity and wider protection remain separate limits | Project owner: Naman Garg; backend assignee unassigned |
| Request error redaction and correlation | Measured | Remaining raw lecture exceptions and error-message echoes removed; shared minimal error logs correlate through generated request IDs ([verification](docs/verification/M1-ERROR-REDACTION.md)); external log/metrics retention and operational review remain open | Project owner: Naman Garg; backend assignee unassigned |
| Frontend lint cleanup | Measured | Remaining nine warnings removed without suppression; lint enforces zero warnings, QR data URLs retain direct rendering ([verification](docs/verification/M1-LINT-CLEANUP.md)); wider public-copy, accessibility and device checks remain open | Project owner: Naman Garg; frontend assignee unassigned |
| Public home/about accuracy and discovery foundation | Measured | Server-rendered truthful copy/FAQ, native mobile navigation, optional validated origin, public-only metadata/sitemap, private noindex/no-store, and production regression checks ([verification](docs/verification/PUBLIC-PAGES.md)); domain/publication approval, social images, Web Vitals and broader accessibility remain open | Project owner: Naman Garg; frontend assignee unassigned |
| Lecture and identity request validation | Measured | Strict lecture allowlists, identifiers/calendar dates/times, scalar identity bounds, 64 KiB bodies and concurrent timing fences ([verification](docs/verification/M1-VALIDATION.md)); duplicate creation remains a non-atomic pre-check, and broader M1 acceptance remains open | Project owner: Naman Garg; backend assignee unassigned |
| CSRF bootstrap and anonymous allocation admission | Measured | Shared Mongo-backed quotas of 2000 new anonymous allocations per client IP and 60 bootstrap reads per existing context per fixed minute; authenticated API traffic remains per account ([verification](docs/verification/M1-BOOTSTRAP-LIMITS.md)). Fixed-window bursts, multiple contexts/IPs, edge protection and capacity validation remain open | Project owner: Naman Garg; backend assignee unassigned |
| Teacher/attendance/launch policies | Approved direction | Recommended Q3–Q5 defaults approved 2026-11-28; named invite issuer and hosting/budget/domain details remain open | Project owner: Naman Garg; institutional assignees unassigned |
| Privacy and contributor rights | Proposed | Counsel/institution and contributor evidence, not an agent legal conclusion | Institution/counsel + project owner unassigned |
| Optional cache/Redis/events | Deferred | Phase 10 bottleneck or real durable consumer, compare cheaper shared limiters | Technical/SRE lead unassigned |
| Database partitioning/services | Deferred | Measured tuned capacity/growth limit and separate migration design | Technical/database lead unassigned |
| AI-1 after reports | Approved | Deterministic feature, separate from later provider-backed AI | Feature/product reviewer unassigned |
| Later AI/proxy signals | Proposed | Per-stage privacy, value and eval review; proxy last, no automatic penalty | Teacher/product/privacy reviewers unassigned |

## Seven decision groups

On 2026-11-28 the user instructed: “go with all the recommendede answers of the questions”. This approves the recommended product/technical defaults below. It does not supply missing people, a hosting budget/provider/domain, student age facts or contributor permission evidence. Implementation status remains separate from policy approval.

| ID | Answer needed | Proposed default / effect | Required decision-maker |
| --- | --- | --- | --- |
| Q1 | **Approved and implemented:** browser-only launch | Opaque HttpOnly session + CSRF; require re-login at coordinated deployment | Project owner: Naman Garg |
| Q2 | **Approved:** six-second rotation, current+previous slots, validation-before-Stop acceptance | A scan validated while active may finish inserting after Stop; retain acceptedAt/stoppedAt boundary evidence. No strict Stop serialization | Project owner: Naman Garg; teacher reviewer unassigned |
| Q3 | **Approved direction:** invite-only teachers, own-lecture scope | Invite issuer still needs a real name; no invented institution-wide admin role | Institution/project owner |
| Q4 | **Approved:** report/cohort defaults and no initial reopening | Asia/Kolkata; completed non-cancelled lectures only; present+late attended; roster frozen at start; preserve deleted history; no student live QR tokens; completed lectures cannot reopen initially | Project owner: Naman Garg; institutional teacher reviewer unassigned |
| Q5 | **Approved direction:** same-origin `/api`, tested replicas and replica-set MongoDB | Provider, monthly budget, product name/domain and actual ingress subnets still unspecified; no infrastructure purchase authorized | Project owner: Naman Garg |
| Q6 | **Approved gate:** synthetic data until institutional privacy review | Student ages and the named accountable privacy reviewer still unknown; real data is not approved | Institution + counsel/privacy representative |
| Q7 | **Approved gate:** verify contributor rights before publication | Actual permission/license evidence and required notices remain to be supplied | Project owner + contributors |

## First 10 tasks

These statuses describe work already in this checkout; do not repeat completed tasks. M1 as a whole remains incomplete.

| Task | Status | Evidence / remaining work |
| --- | --- | --- |
| 1. Record Q1–Q7 and real owners | Open | [Decision log](#seven-decision-groups); recommended defaults approved, but named institutional owners and external facts/evidence remain missing. Independent implementation continues. |
| 2. Install both lockfiles and record environment | Done | [Initial setup evidence](docs/verification/M1-INITIAL.md#verification): Node 22.23.5/npm 12.2.2, clean installs and env examples. |
| 3. Capture frontend type/lint/build baseline | Done | [Baseline and enforced checks](docs/verification/M1-INITIAL.md#verification). |
| 4. Add replica-set/API harness and owner/cohort fixtures | Done for initial harness | [Initial security fixtures](docs/verification/M1-INITIAL.md#verification) and [scan/cohort/race fixtures](docs/verification/M1-SCANS.md#verification). Full API characterization and browser smoke coverage remain open in Phase 1. |
| 5. Redact secret logs and validation echoes with regressions | Done for initial slice | [Initial delivered fixes and regressions](docs/verification/M1-INITIAL.md#delivered) and [request error redaction/correlation follow-up](docs/verification/M1-ERROR-REDACTION.md). External logging/retention review remains open. |
| 6. Enforce QR refresh/status ownership with regressions | Done | [Initial owner/orphan tests](docs/verification/M1-INITIAL.md#delivered). |
| 7. Allowlist lecture updates with protected-field tests | Done | [Initial update tests](docs/verification/M1-INITIAL.md#delivered). |
| 8. Fix missing Lecture import and transactional Stop | Done | [Stop and rollback tests](docs/verification/M1-INITIAL.md#delivered) and [implemented signed lifecycle/validation-before-Stop policy](docs/verification/M1-QR.md). Replica-set deployment verification remains; strict Stop ordering was not selected. |
| 9. Fix frontend errors and remove build-ignore flags | Done | [Enforced frontend build](docs/verification/M1-INITIAL.md#verification); existing warnings remain recorded. |
| 10. Record evidence and revalidate estimates | Partial | [Initial evidence](docs/verification/M1-INITIAL.md) and [scan follow-up](docs/verification/M1-SCANS.md). Estimates remain unvalidated until broader characterization/load work; no further planning round. |

The initial attendance partial-write path has been replaced by one Attendance insert and derived read counts. Signed slot tokens, transactional lifecycle, retained terminal evidence, frozen rosters, correct report APIs, report presentation and the deterministic planner are delivered in linked slices above. Compatible dependency remediation and CI audit gates are also delivered. M1 is still incomplete: Mongo-backed account limits, [CSRF bootstrap/allocation admission](docs/verification/M1-BOOTSTRAP-LIMITS.md), response/transaction budgets and request error correlation are delivered, while wider anonymous/edge protection, in-flight operation limits and wider feature/camera coverage remain open. Audited M2 teacher accommodation/overrides are implemented behind a server flag. The selected browser-session cutover is implemented; shared broader admission/camera/accessibility checks, capacity/recovery evidence and institutional deployment review remain open. Historical coverage gaps remain explicit; no past enrollment was guessed, live database migrated or deployment performed.

## Completion and handoff

M1 evidence must distinguish a unit/component test from real replica-set/API/browser verification. Core release additionally needs accurate reports, selected revocable auth, teacher accommodation/accessibility, required capacity and recovery evidence, institution-confirmed privacy obligations and publication rights. Optional infrastructure and AI remain off unless their own gates pass. No speed, legal compliance, copyright ownership, rankings or AI-citation guarantee follows from this roadmap.

Progress belongs in the decision log and concrete verification records. [Execution details](docs/EXECUTION.md) retain the original tests, migrations and rollback instructions; the [ADR index](docs/adr/README.md) is the architecture reference. Stop revising the plan after this pass and execute the unblocked work.
