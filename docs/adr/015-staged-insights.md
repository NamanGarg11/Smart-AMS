# ADR-015: staged AI insights, outside attendance decisions

Status: AI-1 deterministic planner implemented and verified ([evidence](../verification/AI1-PLANNER.md)); AI-2 and later stages remain proposed.

Accountable owner: Product/teacher reviewer and feature engineer — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

AI consumes committed, authorized records. It never marks/denies attendance, penalizes a student, edits a roster, chooses an access scope, writes raw MongoDB queries, or determines the source-of-truth arithmetic. Ship AI-1 as a deterministic planner immediately after the M2 correct-reports slice, before manual overrides; it has no LLM/provider dependency. Add an LLM only where explanation/question parsing helps. No LLM request is on the scan, Stop, override, session or revocation path.

| Stage | Product result | Deterministic authority / human boundary |
| --- | --- | --- |
| AI-1: “Can I skip?” | Student threshold planner with optional friendly explanation. | Backend computes exact counts and threshold math from agreed policy; explicitly a forecast, not permission or a guarantee. |
| AI-2: ask-your-data | Teacher asks an attendance question in an owner-scoped insights view. | Fixed read-only report tools, parameter schemas, date/range/row limits and server-injected owner; never generated SQL/Mongo pipelines. |
| AI-3: at-risk trends | Rolling attendance/streak/subject-drop indicators and optional teacher summaries. | Explainable deterministic indicators, known denominators and missing-data handling; no predictive certainty or automatic intervention. |
| Later: weekly digests | Teacher-owned narrative PDF/CSV summaries with authorized downloads. | Fixed-scope facts, verified calculations and reviewed narrative; scheduled delivery/channel needs explicit approval. |
| Later: roster import | Suggest mappings for CSV/Excel columns and duplicate candidates. | Stage/preview/validate rows; explicit teacher confirmation invokes a separate authorized deterministic import. AI never creates accounts/roles or enrollments itself. |
| AI-4: proxy review suggestions | Teacher sees evidence-based patterns requiring review. | Flag only; evaluate false positives on shared devices/NAT and genuine simultaneous scanning. Human review/appeal precedes corrections. |

AI-1 math: let `A` be counted attended and `T` eligible completed lectures, and `r` the chosen threshold, `0 < r < 1`. If currently eligible, maximum additional missed lectures is `max(0, floor(A/r - T))`, bounded by any known future schedule. If below threshold, report zero safe misses plus required fully attended recovery lectures `ceil((r*T - A)/(1-r))`. Use integer/rational arithmetic, not model text or imprecise floating rounding. Handle no history, threshold=100%, cancelled/future lectures, late policy, manual corrections, impossible recovery and unknown future schedule explicitly. Scheduled lectures are forecast inputs, not silently inserted into historical percentages.

Proposed fixed tools include `getMySkipPlan({threshold, subject?})`, `listOwnerStudentsBelowThreshold({subject?, from, to, threshold})`, `getOwnerAttendanceTrend({lectureOrSubject, from, to})`. Actor/owner are injected by the server and cannot be supplied or overridden by the model. Check authorization on each tool call, not only when opening chat. Cap rows/date span/calls/time and return structured facts with provenance/as-of timestamps and opaque student references. Resolve names only in the authorized UI when possible. Tool names here are application designs, not claims about a provider SDK.

Minimize/pseudonymize provider payloads; pseudonymous linked records can still be personal data. Do not send names, email, employee IDs, IP/device signals, raw rosters or consent/audit secrets unless a separately approved need/provider contract permits it. Configure provider retention/training/region controls and deletion, per-user/institution token/currency/rate caps, request timeouts and an AI kill switch. Reject model/in-document prompt instructions as untrusted data. Validate arguments/outputs and render text safely. A model failure leaves deterministic reports/attendance available. Follow [OWASP GenAI security guidance](https://owasp.org/projects/top-10-for-large-language-model-applications).

The deterministic planner uses hand-derived arithmetic/authorization fixtures. Before enabling each provider-backed or review-suggestion stage, build a small versioned synthetic/pseudonymized eval set: at least 30 representative/boundary queries initially, including unauthorized requests, malicious roster cells, no data, corrections, threshold arithmetic and contradictory prompts. Require 100% arithmetic/reference-fixture agreement, zero successful cross-owner disclosure/write attempts in the suite, and visible refusal/clarification on unsupported questions. These are suite gates, not proof of universal safety; assess narrative factuality and anomaly false positives with a teacher reviewer, log minimized outcomes and keep a human escalation path.

AI-2 and later remain separately staged; AI-4 proxy review stays last because of its privacy risk. The live insights view may combine heatmaps, an explainable risk list and ask-box without changing core navigation until its staged design is reviewed. Department/head-of-department reporting needs a separately authorized role/scope; current teachers do not inherit institution-wide access. An outbox is considered only when a real incremental/scheduled consumer needs durable event delivery; early stages can use on-demand or scheduled bounded reads.
