# Current implementation and acceptance status

Updated: 2026-12-09. This is the authoritative current status; dated slice records remain historical evidence. The approved incremental service boundary is implemented. Composite milestones, deployment and release acceptance remain open. `releaseCapacityProven=false`.

## Implemented code

| Area | Delivered scope | Evidence |
| --- | --- | --- |
| Attendance and reports | Single durable scan insert and authorized replay; signed QR lifecycle and frozen eligibility; correct present+late denominators, retained deleted history, explicit unknown coverage; atomic owner correction plus audit; deterministic forecast planner | [QR/lifecycle](verification/M1-QR.md), [reports](verification/M2-REPORTS.md), [overrides](verification/M2-OVERRIDES.md), [planner](verification/AI1-PLANNER.md) |
| Authentication and controlled access | Opaque HttpOnly sessions, CSRF, durable revocation, own-session management, bounded quotas/response/transaction work, in-flight admission and server-enforced override cohorts; compatible browser/API security headers | [sessions](verification/M3-SESSIONS.md), [admission/cohorts](verification/ADMISSION-ROLLOUT.md), [headers](verification/ACCESSIBILITY-LAB.md) |
| Teacher activation | Default-off invitation issuance/acceptance, hash-only storage, one-use transactional consumption, memory-only browser fragment handling and shared valid-email rules. The real institutional issuer is still unassigned | [invitations](verification/TEACHER-INVITATIONS.md), [reviewed email fix](verification/TYPED-SERVICES.md#reviewed-email-validation-correction) |
| API boundaries and types | All 27 existing business API operations over 24 paths have canonical OpenAPI/generated public DTOs. All seven Express-free use-case services run as strictly checked native TypeScript, alongside typed planner/mark helpers and compile-only negative fixtures. Private model/native types stay on the API side | [contract scope](api/openapi.yaml), [typed services](verification/TYPED-SERVICES.md), [structure](STRUCTURE.md) |
| Web workflows | Role navigation/auth-loading states, labelled forms, persistent errors and guarded submits, QR refresh/countdown, camera/manual scanner parity, server pagination/full-scope totals, safe CSV/IST output, server-rendered public home/about, FAQ/schema, public-only discovery and social preview | [forms](verification/FORMS-ACCESSIBILITY.md), [scanner](verification/M1-SCANNER.md), [QR display](verification/M1-QR-DISPLAY.md), [CSV](verification/M2-CSV.md), [public pages](verification/PUBLIC-PAGES.md) |
| Automated accessibility and public lab | Keyboard/skip destinations, reduced motion, 320px reflow and axe across eight journeys/24 states; reproducible production-only LCP/CLS/observation-window blocking/resource reports. Incomplete contrast checks remain manual findings | [accessibility/lab method](verification/ACCESSIBILITY-LAB.md), [latest aggregate results](verification/FINAL-INTEGRATION.md) |
| Capacity/recovery tooling | Owned two-API fixtures, volume/boundary/auth profiles, sustained runner, resource/queue/reconciliation metrics and separate logical recovery tooling. Tooling delivery is distinct from passing capacity acceptance | [local harness](performance/LOCAL-HARNESS.md), [sustained profiles](performance/SUSTAINED.md), [recovery](performance/LOCAL-RECOVERY.md) |

Controllers, Mongoose schema implementations and many query/lifecycle helpers intentionally remain JavaScript behind maintained private declarations. This is not a whole-repository TypeScript conversion, and that legacy boundary does not make the approved seven-service slice unfinished.

Current use-case implementations: [attendance](../apps/api/src/services/attendanceService.ts), [corrections](../apps/api/src/services/attendanceCorrectionService.ts), [reports/planner/audit](../apps/api/src/services/attendanceReportService.ts), [accounts/sessions](../apps/api/src/services/authService.ts), [lectures](../apps/api/src/services/lectureService.ts), [QR access](../apps/api/src/services/qrService.ts) and [teacher invitations](../apps/api/src/services/teacherInvitationService.ts). [Private native types](../apps/api/src/types/internal.ts) remain distinct from [generated public DTOs](../packages/contracts/src/api.d.ts).

## Current local verification

Latest bounded slice `c4276a4`, [lecture-read CPU evidence](verification/LECTURE-READ-CPU.md):
fresh **425/425 API**, **14/14 web**, strict types/contract/zero-warning lint
and **95/95 production browser** checks pass. Browser checks reuse the unchanged
configured frontend build. The page-read probe reduced CPU by about 71% with
identical public-field/eligibility results, and direct HTTP/MongoDB tests retain
legacy defaults/casts and private roster exclusion. One earlier full run had an
unreproduced CSRF quota rollover 503; its isolated suite and full recheck passed,
with the failed log retained. No authentication change masks that observation.

The latest no-fault thirty-second mixed calibration dispatched all 1,000 student
identities but dropped 413 arrivals; attendance p95 was 556 ms and display p95
611 ms. All 948 attempted new pairs reconciled; this does not mean all 1,000
students obtained attendance. These results **fail** capacity acceptance. No
benchmark remains running. The target hardware/hosting and budget question is
unanswered; the required full-hour pass is still open.

The [student report query slice](verification/STUDENT-REPORT-QUERY.md), committed
as `c6c0b3e`, removes per-lecture correlated attendance lookups while preserving
denominators/DTOs and using explicit snapshot reads for consistency during Stop
and corrections. MongoDB 5.0+ is required. Fresh checks passed API **424/424**,
web **14/14**, contract/type/strict-lint/build and **95/95 production browser**
checks. Its full-volume calibration completed with 20-cohort oracle equality:
982/1,000 offered report requests dispatched/succeeded, p95 257.66 ms, with 18
late arrivals retained as failures. That single-route stress calibration does
not pass the offered-failure budget. The fixed sustained rerun was cancelled
during an environment interruption after 1,332.72 seconds of hold. Its completed
900-second clean interval passed read latency budgets but failed arrival/failure
budgets. Those results prompted student lecture-page CPU tuning; the delivered
slice and latest failed calibration are recorded above. No full-hour completion
or capacity pass is inferred.

[Final integration evidence](verification/FINAL-INTEGRATION.md) records API **411/411**, web **14/14**, contract drift, strict types, zero-warning lint, a configured-origin production build and **95/95 production browser checks**, including the two public lab tests. Both lockfile audits report zero vulnerabilities after compatible minimatch 11.0.11/Tailwind 4.3.5 remediation. All seven services also loaded from a production-only API install without a loader, compiler or development packages. Independent service/email review is clear after the three type-contract fixes.

The production browser sign-in/reload/revocation journey uses actual Next → Express → disposable MongoDB. Most other browser journeys, including invitation UI, intercept synthetic API responses; invitation activation/transactions have separate real HTTP/MongoDB API tests. A passing invitation UI test is not a browser-to-database activation proof.

The final native verification additionally passed fixture checks, one archive plus four recovery-runner checks, the small smoke, 50/100/200-student boundary matrix and login pressure. The matrix dispatched all 350 arrivals without drops: 262 were accepted and durably reconciled; 88 expired and remain separately classified. One run of 60 login journeys performed bootstrap/login/logout, returning all 180 HTTP 200 responses; login p95 was about 290ms. Cleanup left zero of 16 owned PIDs; hashes of all 245 files in that runtime/config/test freeze were unchanged. The private session proof is `/tmp/sih-final-native-20261208-nqsw8dvi/summary.json`; these diagnostic results are not a capacity release pass.

| Capacity observation | Current status |
| --- | --- |
| Earlier 20×50 classroom burst on fixed 10k users / 100k lectures / 1m attendance fixture and two local APIs | Passed local gates before the query/CPU follow-ups: 1,000/1,000 new accepted/durable scans, p95 76.77ms; zero drops/rejections/errors/mismatches |
| 1,000-user sustained ramp/hold, including required workload interval | Two cancelled attempts retained; second completed the 15-minute clean interval but failed arrival/failure budgets. Latest thirty-second calibration also failed; full-hour acceptance remains open |
| Actual approved hosting, ingress and managed replica-set capacity/failover | External gate; topology and budget not supplied |

The final burst seeded exactly 10,000 users, 100,000 lectures and 1,000,000 attendance rows in 107,015ms; its full reference audit found zero invalid rows in 39,345.47ms. Route p95 was profile 47.32ms, history 278.95ms, student lectures 111.66ms and QR display 74.69ms. All local burst gates passed; raw private evidence is `/tmp/sih-final-classroom-baseline-20261208.json`.

Do not replace the pending sustained/topology entries with a passing burst. Local reports always retain `releaseCapacityProven=false`; repeat capacity verification on the approved managed topology remains required.

## External acceptance still required

- Hosting provider/budget, publication identity/domain, real reverse-proxy path/CIDRs, TLS/secrets and operational owners.
- Named teacher-invitation issuer and institutional privacy/age/purpose/retention decisions, counsel review, approved processors and an institution-observed rights/incident tabletop. Synthetic fixtures remain the only approved data.
- Contributor/source/asset permissions and required license notices before publication; no exclusive-ownership or legal-compliance claim follows from a Git reset or dependency audit.
- Actual-data preflight, approved write-paused index/backfill migration and rollback; managed backups/PITR, agreed RPO/RTO, failover and rolling deployment rehearsal.
- Manual screen-reader/keyboard/zoom/accommodation and actual camera/device review, unresolved contrast checks, field vitals and deployed crawl/social rendering.
- Hosted CI execution after push. The production build/browser/audit/artifact-retention workflow is implemented and locally checked; it has not run on the hosted service for this artifact.

Use [release gates](RELEASE-GATES.md), [privacy operations](PRIVACY-OPERATIONS.md) and [provenance review](PROVENANCE.md). Requested external facts have not been supplied; silence is not approval.

## Conditional work not triggered

Redis, read caches, events/outbox/workers and partitioning remain **deferred** until measured bottlenecks or an approved durable consumer justify them. AI-2 ask-data, AI-3 trends, digests/import and AI-4 proxy review remain **deferred** behind their separate scope/provider/data/evaluation gates. The deterministic AI-1 planner is already implemented and needs no model provider. No second planning round, speculative infrastructure or additional feature is implied by this status record.

## Delivered commit references

`d108c42` service extractions; `5f24b2d` admission/cohort/API headers; `919dbb0` default-off invitations; `71fe582` capacity tooling; `19d0eb7` accessibility/lab; `f2d78cd` strict services/email fix; `1e67e25` audited dependencies and production CI/artifact retention; `4567866` bounded progress; `56aa5f6` scheduler/ramp/mix corrections; `c6c0b3e` snapshot-consistent student reports; `c4276a4` lecture-read CPU reduction and retained failed calibrations. These references do not label a composite milestone or release complete.
