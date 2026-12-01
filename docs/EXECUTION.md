# Execution sequence and verification

Updated: 2026-11-30. [Roadmap and decision log](../PLAN.md) · [Baseline contracts/findings](BASELINE.md) · [Architecture decisions](adr/README.md).

Implementation status: initial tasks 2–9 and the legacy-protocol scan/CORS/audit follow-up are recorded in the [roadmap task table](../PLAN.md#first-10-tasks), [initial evidence](verification/M1-INITIAL.md), and [follow-up evidence](verification/M1-SCANS.md). Unchecked composite items below may contain delivered subparts; they represent full phase acceptance, not a request to redo those subparts.

All estimates are unvalidated until Phase 1 finishes. Numbering below is sequential; phases explicitly marked parallel may proceed independently. The project owner must assign actual people. Do not infer completion from a checkbox or an ADR status.

## Phase 0 — privacy, licensing and decision discovery (M0, parallel)

- [ ] Record answers, named engineering/product/privacy owners, data/processor/age inventory, counsel-confirmed launch-applicability checklist, contributor/license evidence and approved retention matrix.
- [ ] Design notices/rights/grievance and breach runbook, including provider obligations, deletion/backup handling, audit retention and child-user conditions. Test synthetic rights/incident scenarios before real data.
- [ ] Agree model-provider data/cost policy before AI integration; public publication waits for contributor rights and truthful branding.

**References:** [seven decision groups](../PLAN.md#seven-decision-groups), [ADR-012](adr/012-privacy-and-provenance.md), DPDP primary texts/commencement, existing model fields/IP/user-agent storage. **Verify:** inventory covers every stored/exported/provider field; institution signs off applicable basis/retention/processes; rights/deletion/incident tabletop produces evidence. **Guard/rollback:** use synthetic data while unresolved; no “tests passed = legally compliant” claim or erased attribution.

## Phase 1 — characterization and quality baseline (M1)

- [ ] Clean install from both lockfiles; pin supported runtime/tooling and add setup/env examples without secrets. Record actual lint/type/build failures separately from missing environment/network services.
- [ ] Introduce minimal API/replica-set integration, focused component and critical browser tests with disposable owner/cohort fixtures, empty/mixed data and multiple pages.
- [ ] Snapshot all [baseline contracts/workflows](BASELINE.md#feature-and-compatibility-inventory); classify known wrong results as defects, not desired assertions. Capture production bundles/query plans and basic load numbers before infrastructure decisions.
- [ ] Fix current type/lint errors in slices; remove Next build-ignore options and enforce CI checks. Add a minimal flag registry and test server-side gating early.

**References:** Phase 0 docs, current manifests/Next config and route inventory. **Verify:** clean install, documented checks, contract fixture harness and role/browser smoke tests. **Guard/rollback:** no framework-major/directory/schema rewrite mixed into baseline; no blanket `any`/lint/strict bypass.

**Delivered maintenance slice:** [Dependency remediation and audit verification](verification/M1-DEPENDENCIES.md) records compatible upgrades and CI high/critical audit gates. Full characterization and phase acceptance remain open.

**Frontend warning follow-up:** [Lint cleanup verification](verification/M1-LINT-CLEANUP.md) removes the remaining nine warnings and makes `npm run lint` reject new warnings. Historical warning counts in earlier records remain evidence of those earlier runs.

## Phase 2 — immediate P0 fixes and startup reliability (M1)

- [x] Fix the missing `Lecture` import and stop regression **here**, with a test that both session and lecture reach consistent terminal state and failure does not leave half-applied state. Use transactional lifecycle update where necessary; do not wait for M3.
- [ ] Redact bearer/token/password/claims logs and validation echoes; safe centralized errors/request IDs. Owner checks and student live-token denial are delivered ([verification](verification/M1-TOKEN-ACCESS.md)); [remaining raw request errors and correlation](verification/M1-ERROR-REDACTION.md) are addressed. External ingress/provider logging, metrics and retention review remain deployment work.
- [ ] Allowlist update fields; validate IDs/UUID/payload sizes/enums/dates/times/filters and bounded pagination. The [lecture/identity validation slice](verification/M1-VALIDATION.md) delivers strict lecture fields, identifiers, calendar dates/times, merged timing validation, scalar credentials and 64 KiB bodies; owner/status and concurrent timing predicates are preserved. The subsequent [atomic lecture identity slice](verification/ATOMIC-LECTURES.md) closes duplicate create/update races through the full unique index after the required write-paused audit/backfill/index migration. No real-database migration has been applied; broader contract coverage and full phase acceptance remain open. Preserve hashing/serialization hooks.
- [ ] Configure CORS/origins and security/body/deadline limits (env CORS, bounded proxy trust, database stages, transaction retry bounds, API response timer, Mongo-backed account quotas and [CSRF bootstrap/allocation quotas](verification/M1-BOOTSTRAP-LIMITS.md) delivered; wider anonymous/edge protection, security and selected-topology verification remain). Avoid blanket campus-IP throttles that reject legitimate classes; add infrastructure only for a measured need.
- [x] Separate Express app from startup, await DB before listening, truthful liveness/readiness, graceful drain/DB close with deadline and controlled unavailable-state responses ([verification](verification/M1-RELIABILITY.md)).

**References:** backend `middleware/auth.js`, `middleware/validation.js`, `server.js`, `config/database.js`, `utils/qrGenerator.js:141`, owner/cohort patterns in Phase 0. **Verify:** regression first fails then passes; cross-owner/forged-input denial; no sensitive logs; DB-down/startup/shutdown and allowed origins. **Guard/rollback:** no weakening ownership/error secrecy or waiting for auth redesign to land a tiny stop fix.

## Phase 3 — single-insert scans, idempotency and derived QR (M1)

- [x] QR/Stop policy approved 2026-11-28; implement versioned HMAC/token DTO mapping without per-rotation DB writes. Pin protocol at session start and keep the display route/body shape compatible.
- [x] Add acceptedAt/slot/source metadata and signed-protocol/key evidence; retain the natural student/lecture unique index; remove redundant scan-array/counter writes only when compatible read DTOs derive their fields. Retain stoppedAt evidence beyond payload cleanup.
- [x] Return the existing authorized attendance record on duplicate attempts, including a lost-response retry after QR expiry; map concurrent unique-index conflicts to the same result without overwriting corrections.
- [ ] Make start/stop/expiry idempotent with bounded reconciliation and one-active-session constraints. Compare validation/insertion times against retained Stop evidence; flag uncertain boundary cases under the agreed rule.

**Delivered independent slice:** legacy UUID scans now make one insert with no session-array/counter update; lecture/QR readers derive compatible counts. [Verification and deployment preflight](verification/M1-SCANS.md). The [signed QR/lifecycle slice](verification/M1-QR.md) and [report boundary review](verification/M2-REPORTS.md) also implement signed slots, pinned keys, idempotent lifecycle, frozen rosters, retained terminal evidence and advisory boundary flags. Phase 3 acceptance still needs the wider two-replica/clock/load matrix; no strict commit ordering is claimed.

**References:** ADR-004/005, Node crypto, Mongo atomicity/uniqueness, current QR payload and Attendance schema. **Verify:** parallel duplicate attempts, lost response followed by expired QR, foreign student/lecture scope, malformed/wrong/future slots, slot boundaries and skew, start/stop races, session end, reload/display, two replicas and payload TTL. Assert one Attendance insert and **zero scan/session-rotation shared-state updates** on the normal path. **Guard/rollback:** no claim that read-only transactions enforce strict Stop ordering; retain old protocol support only for bounded active sessions, never leak signing keys or lose terminal evidence.

## Phase 4 — correct reports and indexed reads (M2)

- [x] Apply Q4 defaults approved 2026-11-28; correct aggregate-array handling, ObjectId pipeline casting, zero/late results and eligibility calculations.
- [ ] Filter before pagination/count/statistics; consistent totals across all pages, stable sorts, bounded literal search/date ranges and authoritative full-scope dashboard aggregates.
- [ ] Inspect real indexes/data, use projections/lean reads where virtuals are explicitly mapped, replace repeated array joins, and preserve deleted-parent history.
- [ ] Candidate indexes: Attendance student+markedAt+ID, lecture+status; teacher/cohort lecture date+ID; eligible roster; one-active QR. The [atomic lecture identity slice](verification/ATOMIC-LECTURES.md) delivers the full unique teacher/number/class/section/fixed UTC+05:30 day index, including deleted reservations, with conflict preflight and bounded resumable backfill. An audited write-paused migration of the actual database remains required before rollout; no real migration has occurred.

**Delivered slices:** [report API/index/coverage evidence](verification/M2-REPORTS.md), [report presentation/planner evidence](verification/AI1-PLANNER.md), [attendance CSV export checks](verification/M2-CSV.md), [teacher dashboard/list checks](verification/M2-TEACHER-READS.md), [student schedule/dashboard checks](verification/M2-STUDENT-READS.md), [global teacher attendance sorting](verification/M2-ATTENDANCE-SORT.md) and [atomic lecture identity](verification/ATOMIC-LECTURES.md). The latter independently passed API 227/web 14, native fixtures/recovery, type/lint/contract and production Chromium 80/80; an actual 10k/100k/1m synthetic sample with its index active reconciled 1,000 scans and passed all local gates. Live-data/index migration, broader print/accessibility acceptance, sustained/managed capacity and full M1/M2/M4 acceptance remain open; `releaseCapacityProven=false`.

**References:** ADR-004/010, backend attendance/lecture controllers and schema indexes, Mongoose lean docs. **Verify:** fixture-oracle reports, all-present/mixed/no-roster/multi-page/deleted/midnight cases; before/after explain/latency evidence. **Guard/rollback:** named reversible index migrations; no destructive sync at startup, guessed historical enrollment or cache hiding wrong results.

## Phase 5 — deterministic “Can I skip?” planner (immediately after M2 reports)

- [x] Use the corrected report contract and approved denominator/late policy to compute the threshold forecast with exact arithmetic.
- [x] Handle no history, threshold=100%, impossible recovery, unknown schedules, cancelled/future lectures and teacher corrections.
- [x] Ship a clear student forecast UI with deterministic explanations; an external model and event/outbox infrastructure are unnecessary.

**Delivered:** [Planner and report presentation verification](verification/AI1-PLANNER.md). Full M2 and later release gates remain separate.

**References:** [ADR-015](adr/015-staged-insights.md) and correct-report fixtures from Phase 4. **Verify:** hand-derived boundary fixtures and current-user scope; the UI must distinguish forecast from permission. **Guard/rollback:** no changed attendance decision or provider dependency; optional LLM explanation remains a later independent flag.

## Phase 6 — manual attendance override and audit (M2 product addition)

- [x] Define owner-scoped correction and audit-history contracts, explicit reason/status, expected record version and source-specific schema fields. Add the teacher-assisted no-phone/no-camera workflow.
- [x] Atomically write correction plus append-only audit; preserve scan history, support absent/present/late without fabricated QR IDs, surface corrected results to students.
- [x] Add confirmation/error/conflict UI and review/appeal guidance. Permission to view an audit does not grant permission to delete/alter it.

**Delivered:** [Teacher correction/audit implementation and verification](verification/M2-OVERRIDES.md). Editing defaults off; enabling it does not waive institutional/release gates.

**References:** ADR-013/014, current roster/print/CSV flow and Attendance unique index. **Verify:** foreign teacher/cohort denial, concurrent correction conflict, audit transaction rollback, required reason, duplicate retry after correction, keyboard/screen-reader/no-device path; planner reflects corrected reports. **Guard/rollback:** server feature flag, preserve already-created audits/corrections when hidden; never overwrite history or apply anomaly penalties automatically.

## Phase 7 — selected authentication cutover (M3, after M1/M2)

- [x] Browser-only opaque sessions selected 2026-11-28; document chosen session endpoints/cookie/expiry/CSRF and remove the unused option from implementation scope.
- [x] Add indexed hash-only durable sessions/revocation and safe own-session management. For opaque choice, no refresh-family/token interceptor/cross-tab token choreography is needed; protect every unsafe request with CSRF.
- [x] External-client JWT option was not selected and is excluded. Generic credential errors, preserved password hashes, byte limits and shared account/client abuse counters are implemented; wider breached-password/provider/bot defenses remain open.
- [ ] Coordinate browser/replica migration, remove localStorage credentials, retire legacy JWT verifier, require re-login; keep offline/503 distinct from invalid auth. Re-auth for sensitive operations where designed.

**Delivered:** [Session/CSRF/frontend verification](verification/M3-SESSIONS.md) and [coordinated rollout/rollback](AUTH-CUTOVER.md). Code cutover is implemented; the deployment/replica rehearsal and wider gates are not completed.

**References:** [ADR-006](adr/006-session-design.md), OWASP session/CSRF/password guidance, optional RFC 9700/8725; current AuthContext/api/middleware. **Verify:** login/reload/expiry/current/all-session logout, foreign-session denial, fixation/CSRF/Origin, disabled accounts/changed roles across replicas, DB/limiter outage and legacy rejection. JWT option additionally tests replay, family revocation, multi-tab rotation and lost responses. **Guard/rollback:** rollback keeps durable revocation and CSRF, never old seven-day token acceptance; no redundant auth designs shipped without a client requirement.

## Phase 8 — incremental backend/frontend code quality

**Typed planner bounded slice:** [Typed planner verification](verification/TYPED-PLANNER.md) records the pure planner policy's strict TypeScript input/result contract, compile-only contract fixture and focused API/root/CI checks. Native execution uses Node 22.18+ in the 22.x line or Node 24+, with no loader or build. Independent verification passed clean API install/audit (zero vulnerabilities), API 180/web 13 tests, typecheck, strict lint, a production-only installation/import smoke without TypeScript or a database connection, and production Chromium 79/79 using the unchanged validated web build. Full Phase 8, broader backend conversion, service/controller extraction, typed transport DTOs and OpenAPI remain open.

**Planner transport contract bounded slice:** [Public planner contract verification](verification/PLANNER-CONTRACT.md) records canonical OpenAPI coverage for `GET /api/attendance/planner`, generated type-only API/web transport declarations, real HTTP schema assertions and CI schema/drift checks. Independent clean API install/audit (zero vulnerabilities), API 190/web 13 tests, root contract/type/lint checks, production build, production Chromium 79/79 and production-only native planner/controller imports plus app composition with MongoDB disconnected passed. Runtime behavior is unchanged. Full Phase 8, auth/lecture/report/QR contracts, broader backend conversion/service extraction, manual accessibility, capacity and institutional/deployment acceptance remain open.

**Authentication transport contract bounded slice:** [Auth contract verification](verification/AUTH-CONTRACTS.md) records canonical OpenAPI for all eight existing auth/browser-session operations, generated public user/request/session types, typed Axios/AuthContext integration, strict real-HTTP schemas and operation security metadata checks. Runtime API/session/CSRF/quota behavior is unchanged. Independent full API 240/240 passed before the final metadata-only fixes; final auth/metadata 15/15, web 14/14 and contract/type/strict-lint checks passed. Both independent reviews are clear; production build and all 80 production Chromium checks passed. Full Phase 8, lecture/report/override/QR contracts, backend conversion/service extraction, manual accessibility, capacity and institutional/deployment acceptance remain open.

**Teacher QR transport contract bounded slice:** [Teacher QR contract verification](verification/QR-CONTRACTS.md) records canonical OpenAPI for the four existing teacher QR start/refresh/status/Stop operations, closed active/terminal projections, generated transport types, typed Axios and a generated UI-state projection. Runtime API/session/CSRF/quota/transaction behavior and dependencies are unchanged. Initial real-HTTP RED failed on undocumented operations; implementation focused HTTP/metadata/lifecycle/request limits/budgets/transaction checks passed 46/46. Both independent reviews are clear; independent full API 257/257, web 14/14 and contract/type/strict-lint checks passed. A fresh configured-origin production build and all 80 production Chromium checks passed. Full Phase 8, remaining lecture/report/override/scanner contracts and broader acceptance remain open.

**Lecture transport contract bounded slice:** [Lecture contract verification](verification/LECTURE-CONTRACTS.md) adds the six existing lecture create/list/detail/update/delete operations, closed raw-create/derived-read DTOs, canonical create/partial-update/query types and typed Axios methods. Runtime handlers/models/security/dependencies are unchanged. Initial real-HTTP RED failed all six undocumented successes; final implementation HTTP/metadata selection passed 18/18 and root API/web typecheck passed. Both independent reviews are clear with no actionable findings. Independent full API 275/275, web 14/14 and contract/type/strict-lint checks passed; a fresh configured-origin production build and all 80 production Chromium checks passed. All 13 prior paths and 89 prior components are unchanged. Full Phase 8, attendance/scanner/report/override contracts, broader typed services and external acceptance remain open.

**Attendance report transport contract bounded slice:** [Attendance report transport verification](verification/REPORT-CONTRACTS.md) adds four existing student-history, teacher-scoped student-history, owner roster and teacher aggregate GET contracts with closed projection DTOs and typed Axios/query/UI aliases. Focused HTTP/metadata/existing report checks passed 37/37; generation, contract drift, root API/web typecheck and preserved prior contract values passed. Optional/null historical identity and marks receive minimal render guards, with browser regressions added. Both independent reviews are clear after the historical null-status fix. Independent full API **294/294**, web units **14/14**, contract/schema drift, root API/web typecheck and zero-warning lint passed. A fresh configured-origin production build and all **83/83 production Chromium checks** passed, including the three legacy-field regressions, with no retries or failures. Final frozen-source integrity and owned-resource cleanup checks passed. Full Phase 8, scanner/marking/correction/audit contracts and external acceptance remain open.

**Delivered bounded slices:** [QR display reliability](verification/M1-QR-DISPLAY.md) covers expiry/active-state responses, serialized refreshes, cancellation, stale-image hiding and visible retries. [Camera/manual scanner reliability](verification/M1-SCANNER.md) adds shared submission/feedback and camera lifecycle guards. Physical devices, broader API deadlines and full phase acceptance remain open.

**Form feedback follow-up:** [Lecture creation and registration verification](verification/FORMS-ACCESSIBILITY.md) records associated labels/headings, backend-aligned field bounds, an India-day default, persistent errors, guarded busy feedback and cancellable lecture creation. Auth/create/attendance notifications share Sonner; unused toast dependencies are removed. Independent local checks passed clean web install/audit (zero vulnerabilities), 13 unit tests, type/lint/build and 70 production Chromium checks; the final test-only navigation strengthening passed 6 form checks with fresh type/lint. Full Phase 8/M1/M2 and manual assistive-technology/device acceptance remain open. The subsequent attendance recovery slice is recorded below.

**Teacher attendance follow-up:** [Attendance recovery verification](verification/TEACHER-ATTENDANCE-RECOVERY.md) records persistent initial read/retry guidance, retained stale rosters/statistics and unsaved correction reasons, aborted/fenced superseded reads, correction reload guards, IST dates/timestamps and table/print basics. Independent local verification passed 13 web unit tests, typecheck, zero-warning lint, a production build and all 79 production Chromium checks. No backend/dependency changes or live deployment occurred. Full Phase 8/M1/M2, manual accessibility/device acceptance, capacity and typed service/DTO extraction remain open.

**Client deadline follow-up:** [Shared API/CSRF budgets](verification/M1-CLIENT-DEADLINES.md) bound preparation and dispatched HTTP requests without replaying uncertain mutations. Total server/transaction budgets and broader shared abuse limits remain open.

**Database stage follow-up:** [Database wait and execution bounds](verification/M1-DATABASE-BOUNDS.md) cover pool/socket waits, supported query/aggregation execution and transaction commit commands, with the patched MongoDB 6.22 driver. These limits do not bound a whole request, transaction callback or the driver's transaction retry window. Total handler/transaction budgets and broader shared abuse limits remain open.

**Transaction retry follow-up:** [Bounded transaction orchestration](verification/M1-TRANSACTION-BUDGETS.md) replaces the driver's long convenience retry loop at all six application call sites. Finite attempts and cooperative elapsed-budget checks prevent starting new attempts or committing an expired callback. In-flight commands and arbitrary callback work still require the separate HTTP response and late-operation fences.

**Shared admission follow-up:** [Per-account request limits](verification/M1-REQUEST-LIMITS.md) implement Mongo-backed scan, QR polling/refresh, read and write quotas after authoritative authentication. Counter TTL cleanup is an explicit migration. Logout/revocation stay available, Stop is separate from QR polling, and campus IPs do not share a quota. [CSRF bootstrap/allocation admission](verification/M1-BOOTSTRAP-LIMITS.md) is delivered separately; wider anonymous/edge protection, limiter-overhead capacity measurement and in-flight operation limits remain open; no Redis purchase is implied.

**API response follow-up:** [Response budgets and late-operation fences](verification/M1-REQUEST-BUDGET.md) add the default eight-second HTTP response timer before CSRF/body parsing and request-scoped guards before later model/transaction dispatch. This supersedes the earlier slices' pending response-timer item. No preemption or rollback guarantee is made for in-flight commands or a blocked event loop; selected-topology timing/load, wider anonymous/edge protection and release verification remain open.

**Bootstrap admission follow-up:** [CSRF bootstrap and anonymous allocation limits](verification/M1-BOOTSTRAP-LIMITS.md) admit 2000 new anonymous allocations per client IP per fixed minute and 60 reads per existing context per fixed minute, using shared MongoDB counters. Origin denial runs before session/counter work; exhaustion and storage errors create no session or cookie. Authenticated API admission remains per account. Fixed-window bursts, multiple contexts/IPs, edge controls and capacity/rollout acceptance remain open.

- [ ] Extract features in touched slices: thin route shells/controllers, service policies/use cases, focused models/queries, typed transport DTOs and OpenAPI. Convert backend slices to TypeScript with tests; keep public database/document types private.
- [ ] Fix role destinations/valid navigation, auth-loading states, scanner array/rawValue adapter and camera/manual QR parity; use one in-flight submit and cancellation/stale-response handling.
- [ ] Fix initial QR image/sessionId, server-derived countdown and cancellable display refresh; do not announce every tick. Add real pagination/totals/error/retry, matching toast renderer and safe CSV quoting/formula handling.
- [ ] Keep static public content server-rendered, isolate heavy scanner/charts, preserve visual states/keyboard/reduced motion, stabilize animation data. No global state/query framework solely to reorganize files.

**References:** ADR-002/003/014, source references in findings, scanner 2.3.1 docs. **Verify:** full role journeys, camera denied/no device, success replay, teacher accommodation, screen reader/keyboard/zoom, CSV/print, strict lint/type/build and API contracts. **Guard/rollback:** one feature slice per change, no simultaneous major upgrade or UI redesign; no inaccessible timed text-only fallback presented as the only accommodation.

## Phase 9 — parallel public SEO/AEO/GEO

**Delivered bounded slice:** [Public-page verification](verification/PUBLIC-PAGES.md) records truthful server-rendered home/about copy and FAQ, native mobile navigation, optional validated publication origin, public-only metadata/discovery, private noindex/no-store, system fonts and unused animation removal. Final serial tests passed API 176/176 and web 13/13; production Chromium passed 62/62 with origin unset and the configured-origin public selection passed 7/7. Global attendance sorting is delivered separately in [Phase 4 evidence](verification/M2-ATTENDANCE-SORT.md); the bounded create-lecture/register form slice is recorded in [Phase 8 evidence](verification/FORMS-ACCESSIBILITY.md), with wider accessibility acceptance still open.

**Delivered bounded public social slice:** [Social-preview verification](verification/PUBLIC-SOCIAL-PREVIEW.md) records a fixed 1200 × 630 PNG with the bundled local font, one-day public caching and no request-derived content. Only home/about with a validated configured origin advertise its absolute OG/Twitter URL; unset origins omit images and private metadata remains unchanged. Independent web 14/14, root type/lint/contract, both production builds, unset full production Chromium 80/80 and configured public 8/8 passed. Supplementary HTTP, visual/source-integrity/cleanup checks and two clear reviews are recorded. Full Phase 9 remains open for domain/publication/privacy approval, lab/field vitals, manual device/accessibility evidence and deployed social-platform cache/render checks; no site was deployed.

- [ ] Start truthful copy/server-visible headings, valid public links and client-island separation alongside M1; canonical publishing waits only for identity/domain, not auth/report rewrites.
- [ ] Add metadata/canonicals/social images, public-only sitemap/robots and verified matching JSON-LD. Keep private/auth noindex, actual authorization, no-store and no personal data in previews/schema.
- [ ] Optimize public bundle/images/fonts/layout stability and reduced motion; configure Search Console after domain ownership and collect privacy-preserving field vitals.

**References:** [ADR-011](adr/011-public-discovery.md), Next.js 15 metadata conventions, Google search/AI docs. **Verify:** no-JS/production HTML/header assertions, public-link crawl, structured-data checks, mobile lab metrics and subsequent field/index inspection. **Guard/rollback:** no invented capability/brand/URL, hidden keyword text, AI-citation guarantee or crawler auth bypass; independent reversible rollout.

## Phase 10 — baseline capacity and infrastructure decision (M4 entry)

**Delivered tooling slices; Phase 10 remains partial:** the [isolated local harness](performance/LOCAL-HARNESS.md) runs two actual API processes against an owned synthetic replica set with open arrivals, resource/index samples and durable response-identity reconciliation. The [earlier small-fixture evidence](verification/PHASE10-LOCAL-HARNESS.md) remains historical. [Independent full-volume verification](verification/PHASE10-FULL-VOLUME.md#independent-verification-of-the-final-source) confirmed exact pre-load 10,000 users/100,000 lectures/1,000,000 attendance with skewed 714-day history and zero-invalid full audits. Utility 13, default/miniature native fixtures, API 203/web 13 and type/lint/contract checks passed with unchanged source and clean owned-process/directory cleanup. The short 20×50 sample durably reconciled 1,000/1,000 scans (p95 38.06 ms), 50/50 reads and 40/40 display polls. All four strict read gates passed, including student lecture p95 473.03 ms; the earlier 717.50 ms observation remains unresolved. `releaseCapacityProven=false`. Full M4/Phase 10, sustained-load, complete-metrics, sizing/cost and managed/final-topology recovery gates remain open; no deployment or infrastructure decision occurred.

**Bounded query fix, independently measured:** [student lecture query evidence](verification/STUDENT-LECTURE-QUERY.md) diagnoses the exact frozen-roster OR unfrozen-cohort page/count query and adds only the schema-existing `{ class: 1, section: 1, date: 1 }` index to the explicit audited migration. On one owned full-volume fixture, default page documents examined fell 100,000→2,006 with identical ordered DTOs; warm six-sample HTTP p95 fell 400.56→29.78 ms. The following actual burst accepted/reconciled 1,000 scans (p95 12.99 ms), student lectures p95 28.91 ms and all local gates true. API 206/web 13 and type/lint/contract checks passed; 227 source/configuration hashes stayed unchanged and owned resources were cleaned up. The committed diagnostics are read-only; the external comparator and its baseline reconstruction limits are documented in the evidence. No real-database migration or deployment occurred. The sustained and final-topology gates below remain open, with `releaseCapacityProven=false`.

**Bounded local recovery slice:** [independent logical recovery evidence](verification/LOCAL-RECOVERY.md) verifies a separate small 2×10 synthetic fixture through a private typed archive into a second owned database. Native equality across 10 collections/67 documents/27 indexes precedes target HTTP; retained sessions/history and stopped attendance identity/no duplicate pass. Native 1/1, HTTP/signal 4/4, API 209/web 13, unchanged default fixtures and type/lint/contract checks passed, with clean resource removal and two clear reviews. [Commands and isolation limits](performance/LOCAL-RECOVERY.md) remain separate from the load harness. Provider recovery, sustained load and full M4/Phase 10 acceptance remain open; `releaseCapacityProven=false`.

**Fixed full-volume recovery extension, independently measured:** the [bounded extension evidence](verification/FULL-VOLUME-RECOVERY.md) records the sole `--volume=baseline` opt-in, 15 GiB fixed initial reserve and two TTL-disabled owned databases. The actual pre-HTTP 10k/100k/1m fixture passed full native zero-invalid audits; post-scan attendance was 1,000,001. All 10 collections/1,110,009 documents/1,142,982,371 JSONL bytes/28 indexes matched before retained-session/history and stopped-identity/no-duplicate HTTP checks. Existing 5s archive/count bounds passed; total before cleanup was 364,527.15 ms. API 244/web 14, native 1+HTTP/SIGINT 4, default/miniature fixtures, contract/type/strict lint and integrity/cleanup checks passed with 171 source/configuration hashes unchanged; both reviews were clear. Provider backup/PITR, agreed RPO/RTO, deployment and full M4/Phase 10/12 gates remain open; `releaseCapacityProven=false`.

Run on the simple baseline after core correctness/session work, before optional Phase 11. Earlier Phase 1 numbers are diagnostic; this is the comparable capacity baseline. Use two API replicas, same-origin routing and a right-sized managed replica set; start provider sizing from budget plus data working set, not an unapproved purchase. Candidate API resources are 2 vCPU/2 GiB each, subject to measured results. Budget all per-server driver pools, monitoring sockets and rolling-replacement replicas; do not allocate a DB connection per user. See [MongoDB pool settings](https://www.mongodb.com/docs/drivers/node/current/connect/connection-options/connection-pools/).

- [x] Deliver and independently verify local synthetic fixtures at 10,000 users/100,000 lectures/1,000,000 attendance rows with realistic histories/owner/cohort skew, bounded seed/audit, resource limits and short open-arrival request mix/offered/achieved measurements. This completes only the local fixture slice.
- [ ] Establish institution-approved larger real-volume targets if known, sustained workload/think times and browser journeys on the final topology; the local fixture does not satisfy these acceptance gates.
- [ ] Run the release/stress matrix below without optional caches/workers. Measure query plans, CPU/IO/memory, pool waits, limiter overhead, accepted/failed scans, honest token expiry, event-loop delay and final record counts.
- [ ] Tune indexes/projections/bounded concurrency first. Produce `docs/performance/baseline.md` with pass/fail, bottleneck, measured headroom, cost estimate and either “no additional infrastructure needed” or a bounded Phase 11 proposal.

| Scenario | Classification and test |
| --- | --- |
| 1,000 concurrent active users | Required: ramp then hold 60 minutes; declared read/dashboard/history/scan mix and realistic think times; record achieved RPS, with an initial 200 RPS mixed-load validation interval of 15 minutes unless observed product traffic justifies another documented mix. Never lower the 1,000-user requirement. |
| Class-start burst | Required: **20 sessions x 50 distinct students** =1,000 total, over ten seconds with normal teacher display traffic. Also test representative 50/100/200-student classes and near-slot-boundary capture/slow mobile conditions. |
| Distributed one-second surge | Stress/exploratory: 1,000 valid requests within one second across sessions. Record saturation/recovery; promote to release gate only if real arrival requirements establish it. |
| One 1,000-seat session | Extreme stress, not the classroom release gate. Promote only if actual lecture halls require it. Shared/duplicate requests are separate from distinct-student throughput. |
| Auth pressure | Required session/profile/logout/revocation traffic; JWT refresh storm only if JWT selected. Test bcrypt login pressure/abuse separately from logged-in API capacity. |
| Failures | Required single API loss, Mongo failover/DB pressure and selected limiter outage. Test cache/worker failures only if those components are actually introduced. |

Mint display tokens just before timed tests and preserve the selected grace/session-end rules. Invalid/expired/duplicate requests must be reported separately; valid target-load rejection (429/503/timeout/overload expiry) counts against capacity, not a passing low-5xx figure. Confirm every initially valid accepted student has exactly one durable record. Do not extend validity merely to pass the test.

Initial release budgets: p95 reads <=500 ms; class-start accepted scans <=750 ms; unexpected failure <0.1%; no lost/duplicate accepted records; correct documented Stop/idempotency behavior. One-second/1,000-seat stress gets p95/p99/saturation diagnostics, not an invented guarantee. If a proposed RPS/latency mix changes, record product/measurement rationale; 1,000 concurrent active users remains the minimum. Capacity is not proven until the tests run.

**References:** [ADR-004](adr/004-attendance-idempotency.md)–010, versioned load-tool docs, fixture/query-plan artifacts. **Guard:** no mandatory Redis/outbox/worker hidden in the baseline; no omitted dropped iterations or misleading closed-loop throughput.

## Phase 11 — conditional scaling changes after Phase 10

- [ ] Proceed only for a recorded baseline bottleneck or real event consumer. Compare edge/Mongo/Redis limiter total cost; provision Redis only if selected for a concrete need.
- [ ] If expensive repeated reads miss budgets, add only the scoped TTL cache in [ADR-009](adr/009-conditional-cache.md). Test cold/warm/stale-fill, tenant/owner isolation, stampede and outage admission. Do not add an outbox just for TTL invalidation.
- [ ] If a committed product feature needs durable events, implement [ADR-008](adr/008-conditional-events.md) with transactionally written minimal events, worker leases/dedup/retry/dead-letter/replay; test crashes before/after effects/ack and recovery. Scheduled/on-demand reads remain valid alternatives.
- [ ] Re-run identical workloads, retain cost/latency/DB-work before/after and remove ineffective complexity. Record partitioning as deferred unless measurements justify a separate migration design.

**References:** [ADR-007](adr/007-measure-before-infrastructure.md)–010/015; cache-aside and transactional outbox primary docs. **Verify:** demonstrated bottleneck improvement, bounded freshness/recovery and unchanged auth/attendance correctness. **Guard/rollback:** bypass optional cache under bounded admission, preserve pending events if enabled, and never return queued scan acceptance as durable attendance. A passing baseline can close this phase as unnecessary.

## Phase 12 — deployment, recovery and release retest

**Partial preparation only:** the [small owned synthetic recovery slice](verification/LOCAL-RECOVERY.md) and [fixed full-volume local follow-up](verification/FULL-VOLUME-RECOVERY.md) independently verify private typed archive/restore, retained sessions/history, durable Stop replay and catchable-signal cleanup. The full-volume run matched 10 collections and 1,110,009 documents before target HTTP. Provider backup/PITR, agreed production RPO/RTO and final-topology rehearsal gates below remain open. No deployment or real-database restore occurred.

- [ ] Repeat required capacity scenarios on the selected final topology and during rolling deploy/single-replica loss; provide reserve or explicitly document degraded behavior before reliability claims.
- [ ] Rehearse DB backup/restore and failure recovery; set agreed RPO/RTO from actual tests, not just a plan. Test graceful drain <=30 seconds and readiness false during drain.
- [ ] Verify minimized metrics/logs, alert owners/runbooks, flags/canary/rollback and query/pool/resource budgets. If enabled, test cache failure and worker backlog/replay; otherwise do not invent their SLOs.

**References:** final deployment docs and Phases 10/11 evidence. **Verify:** reproducible raw results, no false success before commit, restore evidence and institutional counsel/rights review. **Guard:** never downgrade auth or silently lower capacity to pass; keep the previous compatible artifact/config and account for writes since backups.

## Phase 13 — core release verification

- [ ] All original [baseline workflows](BASELINE.md#feature-and-compatibility-inventory) and approved manual accommodation pass on fresh/migrated databases and production builds.
- [ ] P0/P1 defects, idempotency/Stop policy, chosen auth/CSRF/revocation, owner/cohort denial, report/percentage/date/history/CSV correctness and two-replica cases have direct regression evidence.
- [ ] Lint/type/build/API/component/browser checks pass without ignored failures. WCAG AA scope has automated plus manual keyboard/screen-reader/timing evidence and documented unresolved issues.
- [ ] Required 1,000-user/class-start scenarios pass; extreme stress results are recorded separately. Infrastructure introduced only with evidence; unused optional phases are explicitly closed, not marked implemented.
- [ ] Privacy/age/retention/incident, contributor/asset rights and public-copy/domain decisions are recorded before real-data/public rollout; no release assertion of exclusive rights or guaranteed legal compliance.
- [ ] Server flags enforce canary cohorts and have owners/removal plans; migrations/restore/rollback are rehearsed. Public-only metadata/SEO checks pass without student/token leakage.
- [ ] Provider-backed and later AI remains off unless its Phase 14 data/provider/eval/human-review gates pass. The deterministic planner may ship after Phase 5 correctness/access checks without a model provider. Core attendance stays usable if all insights features are unavailable.

## Phase 14 — remaining staged insights and AI (AI-1 already follows M2 reports; AI-4 last)

- [ ] AI-2 next: owner-scoped fixed report tools, ask-box and evidence/as-of links. Test malicious prompts/tool arguments/CSV text and deny raw query execution or writes.
- [ ] AI-3: explainable trends/risk list/heatmap with missing-data/false-positive review; optional narrative grounded only in returned facts.
- [ ] Later digests/import: approve role/scope/channel and deterministic confirmation flow; formula-safe CSV, bounded file sizes/rows and duplicates preview. No new department-wide authority or automatic account creation by the model.
- [ ] For each stage: provider/retention/transfer/cost approval, token/currency/rate caps, timeout/kill switch, small eval set with arithmetic/authorization/adversarial cases and teacher factuality review. Measure usage/value before later stages.
- [ ] AI-4 last: review-only proxy suggestions, after the other staged features and a dedicated age/purpose/privacy review. Minimize optional signals, explain uncertainty and require teacher review/appeal; no automatic penalty or identity inference from shared IP/device.

**References:** ADR-012/013/015, deterministic report contracts, OWASP GenAI guidance. **Verify:** zero successful cross-owner disclosure/writes in the eval suite, exact fixture math, safe unsupported-question handling and deterministic fallback during provider outage/cost exhaustion. Review anomaly precision/false positives with teachers; do not claim general safety from the small suite. **Guard/rollback:** each stage independently flagged; remove provider access without affecting attendance; keep rights/deletion/audit behavior for generated artifacts.

## Migration and rollback protocol

1. Inspect actual collections/indexes/consumers; back up and restore to staging. Audit duplicates, orphan attendance, terminal-session conflicts and counter drift with read-only/dry-run tooling.
2. Add compatible source/acceptedAt/audit/terminal-state fields and required indexes with resumable idempotent backfills. Do not fabricate historical enrollment, missing Stop timestamps.
3. Deploy compatible readers before removing redundant scan-array/counter writes. Reconcile using authoritative Attendance; preserve original snapshots, correction history and approved retention/legal holds.
4. Pin QR protocol/policy per session; canary only on permitted test/cohort scope. Keep bounded old protocol compatibility for existing live sessions, not indefinite insecure fallback. Minimal terminal evidence must survive payload TTL/reconciliation.
5. Cut over the selected auth model across browser/replicas, retire legacy JWTs and require re-login. Rollback retains secure session/revocation/CSRF handling; never re-enable old credentials.
6. If optional events/cache land, version schemas/keys, retain pending/dead-letter work and reversible consumers. Roll back ineffective caches without loosening abuse controls.
7. For overrides, change record and audit atomically; history survives flag rollback. For AI/import, stage/preview, authorize each operation and preserve approved data deletion/audit policies.
8. Remove old fields/indexes in a separate migration after compatibility/rollback window and retention decisions. A database restore must account for valid attendance since the backup; do not blindly discard new writes.

## Review record

Each change records concrete behavior, source/docs, migration/flag impact, verification output, rollback and named owner. Core release requires the original workflows, approved corrections, secure selected auth, correct reports, realistic 1,000-user capacity, accessibility evidence and institution-confirmed privacy/publication gates. AI availability never controls attendance.
