# Sustained capacity tooling verification

The new harness is an explicit manual local exercise, separate from existing burst defaults. It supplies fixed sustained/smoke/class-capture/login-pressure profiles, owned API loss/restart under traffic, exact offered route plans, constant-memory latency histograms, active-identity-per-minute counts and durable reconciliation. Its one-member Mongo topology always reports `releaseCapacityProven=false`.

The sustained schedule is fixed: 120-second ramp, then exactly 60 minutes comprising one controlled-failure minute at 196 student + 4 teacher RPS, the next 15 clean validation minutes at the same 200 RPS, and the remaining 44 minutes at 48 student + 2 teacher RPS. The initial clean validation interval begins after controlled recovery so intentional loss does not invalidate the required clean-rate measurement. It uses 1,000 distinct active student identities, with 64 student and 8 teacher request limits. Later scan journey steps are replays of initially offered pairs, not new attendance writes. See [complete commands and interpretation](../performance/SUSTAINED.md).

Before native verification, these lightweight checks passed on this working source:

```sh
node apps/api/tests/performance.test.js
node apps/api/tests/performance-volume.test.js
node apps/api/tests/performance-sustained.test.js
node --check apps/api/scripts/performance/sustained-runner.js
node --check apps/api/scripts/performance/owned-runtime.js
```

These comprise 11 existing scheduler/parser tests,3 existing baseline-recipe tests and 7 new planner/fake-clock/parser/accounting tests. The new tests exercise fixed 1000/60 minute/15 minute definitions, opt-in/refusal rules, deterministic clock scheduling with concurrent role schedules, cancellation, route offered-count offsets and slow new acceptance hidden behind fast replays. They do not create Mongo processes, perform a 60-minute hold, establish a throughput result or replace native verification.

The restricted `node --test` child runner initially returned an uninformative child failure; direct invocations exposed assertions for correction. The final authorized invocation outside that restricted child sandbox passed all **21/21** performance tests (11 existing scheduler/parser, 3 existing baseline recipe, 7 new sustained tests):

```sh
node --test apps/api/tests/performance.test.js apps/api/tests/performance-volume.test.js apps/api/tests/performance-sustained.test.js
```

Native checks ran serially in the authorized window with loopback/Mongo permission:

```sh
node --max-old-space-size=384 apps/api/scripts/performance/sustained-runner.js --profile=smoke --output=/tmp/sih-sustained-smoke-20261207-2.json
node --max-old-space-size=384 apps/api/scripts/performance/test-fixtures.js
```

Both exited 0. The smoke held for 8,010.72 ms and dispatched all 32 student + 8 teacher scheduled arrivals with no late/in-flight/cancel drops. Four new scans and four explicit replays produced four durable rows with zero accepted missing, response-ID mismatch, duplicate pair, uncertain committed or unattempted committed counts. Every declared student identity was dispatched in its single partial minute; the smoke is not a sustained-user proof. API 0 was killed at 4,523.10 ms; replacement authenticated access returned 200 at 6,492.40 ms. Five expected dead-target read transport errors remained in the offered denominator. The inclusive offered-failure gate correctly failed; accepted latency/activity/durability checks passed. `releaseCapacityProven=false` remained explicit.

Driver checkout events supplied durations with zero unavailable-duration events in the retained smoke samples. Quota-query timing, API IPC event-loop/CPU/RSS and factory-derived Mongo PID CPU-tick/RSS/IO observations were present. The short sampling interval left only one procfs sample for the replacement and no post-startup pre-kill procfs sample for the killed API; zero observed deltas there are incomplete coverage, not zero process work. API IPC samples separately retain actual cumulative CPU observations.

The updated native fixture check passed owned/default/count/space/defaults/model-validation/full-reference/unique checks, rejected 201-student and 4,000-student recipes before mutation, verified a positive owned Mongo PID, and seeded/audited the fixed miniature 48-user/424-lecture/600-attendance recipe. No full baseline or long workload ran in this worker's window.

The first smoke attempt correctly refused `/tmp` as tmpfs before Mongo startup. The existing private disk-backed `~/.cache/smart-ams-perf` database/archive root was restored; the root's ownership/mode 0700 check and original tmpfs/storage guards remain. Reports/logs use `/tmp`.

Actual 50/100/200 matrix, separate login-pressure and final-source 60-minute baseline evidence remain pending for the parent verification window. The real profile now injects failure at 17 seconds and starts recovery at 32 seconds to overlap initial fresh writes; it has not been substituted with the smoke's timing or claimed as already run.

Prior measurements remain available in [baseline observations](../performance/BASELINE-OBSERVATIONS.md). Preserve failures and missing/unavailable metrics. In particular, injected direct-routing API loss causes expected errors that still count against offered work, and a later replay cannot erase an initially uncertain durable write. API replacement proves neither managed Mongo election nor provider ingress failover.

## Review hardening before the long run

Independent review prompted fixed native-client bounds (5s selection/connect, 1s pool wait, 150s non-recovery socket inactivity; recovery limits retained), the seed-phase resource observer, sanitized failure/setup/progress evidence, HTTP504 `REQUEST_TIMEOUT` accounting, and output-existence/symlink preflight. Native audits keep their 120-second server bounds. The cooperative 75-minute abort does not interrupt an in-flight driver operation; socket inactivity is not a total operation deadline, and cleanup may finish after the abort signal. No hold duration is shortened to fit an overlong setup.

Four additional pure tests cover driver-bound invariants, HTTP504 deduplication, failure metadata/redaction and existing/dangling-symlink output refusal. Native smoke/fixture numbers above precede this hardening and are not claimed as final-source proof. The parent will rerun native checks after the app freeze.

After these review fixes, the same authorized lightweight command passed **25/25** tests (11 sustained tests, 11 existing scheduler/parser tests and 3 baseline-recipe tests). Syntax checks for fixture/report/runner modules and `git diff --check` also passed. No native workload was started during the concurrent app-test window.

## Clean interval separation

The final fixed profile separates the initial 60-second fresh-scan/fault exercise from a subsequent 900-second clean 200-RPS validation and 2,640-second lower-rate hold. All three total exactly 3,600 seconds and retain the 1,000-identities-per-minute gate. The clean gate checks successful recovery/both API processes alive at its boundaries, full duration, exact role offered/dispatched counts, complete route denominators and every route's accepted p95/offered-failure budget. Inclusive fault-minute failures remain separately visible. Clean scan traffic after initial acceptance is predominantly replay traffic. The earlier 8-second smoke did not execute this new three-phase schedule.

After the clean-interval adjustment, the authorized lightweight command passed **26/26** tests (12 sustained + 14 existing scheduler/parser/recipe checks). Both sustained modules passed syntax checks and `git diff --check` was clean. This final three-phase source still awaits the parent's serial native smoke and real long-run verification.

## Cancelled wave diagnostic and harness corrections

The first actual full-volume sustained attempt was stopped with SIGINT after persistent attendance-history latency exceeded the unchanged 500 ms accepted-read p95 gate. It is a **cancelled failed diagnostic**, not a completed 60-minute or 15-minute acceptance result. Aggregate report `/tmp/sih-final-sustained-baseline-20261208.json` has SHA-256 `9efc14b46c1c29e0e4f72f7da07dd53a5ecebc207ee71cc138320f5f67482298`; it remains private and is not committed.

The invocation elapsed 484,790.91 ms including setup/ramp, with only 259,797.83 ms of hold. The clean phase ran only 199,772.50 ms of its planned 900,000 ms. Attendance accepted p95 was 1,417 ms overall and 1,395 ms in that partial clean phase. The fixed 1,000/60-minute activity and clean-interval gates failed; intentional cancellation counts the remaining planned arrivals as cancelled, so partial phase failure fractions are not completed-throughput estimates. The report retained all failures: the 2,000-request ramp had 1,941 successes and 59 quota 429s; attendance had 3,920 successes, one 503 and 296 transport errors across its dispatched samples. Controlled API loss contributes transport failures; it does not explain away the separately observed slow accepted attendance responses.

Durable reconciliation found 1,000 rows, zero accepted-missing, response-ID mismatches or duplicate pairs, and 333 initially failed/uncertain pairs with a durable row. Later explicit scan journey steps can create those rows, so this conservative uncertainty count is retained rather than claimed as lost writes or erased by later replay success. Parent cleanup confirmed the owned cache root empty and source hashes unchanged. `releaseCapacityProven=false`.

Two workload defects were then reproduced with pure clocks/counts before correction:

- `openArrivals` waited once and could dispatch 0.17 ms early after a fractional timer wake. The ramp's clock-derived active count plus `n % active` then aliased even arrivals to identity 0. An offline ideal schedule used identity 0 three times, while an early-even schedule used it 1,001 times; every-fourth-arrival early gave one identity 253 requests in one ramp minute, above the unchanged 180/minute quota. Actual per-identity counts were absent from the cancelled report, so the exact 59 quota rejections cannot be assigned retrospectively to a particular identity/bucket. The scheduler now rechecks deadlines with upward-rounded remaining sleeps and honors cancellation inside that wait. Ramp selection now uses `floor(n/2)` and reports aggregate identity/offer/dispatched maxima, guaranteeing exactly two planned offers per student.
- Student journeys previously sent 1,000 successive requests to one route, yielding 5.102-second 196-RPS waves and a 20.408-second four-route cycle. That is legitimate recorded stress exposure, but not the declared continuous mixed workload. The corrected deterministic journey adds identity offset `i % 4`, keeping per-student route progression, total 200 RPS, 1,000 identities, 64-student in-flight cap, the 60-minute hold, the clean 15-minute interval and all latency/failure/QR policies unchanged. The clean plan now has exactly 44,100 offers per student route plus 3,600 teacher displays. All first scans remain within the nominal first 20.408 seconds, including 167 planned fresh pairs in the unchanged 17–32-second fault window. Timing and actual acceptance remain measured, never guaranteed by the plan.

These corrections do not repair or excuse the application attendance-query bottleneck. Its query investigation and final-source native calibration/full-hour rerun are separate work. No passing sustained result is inferred from the corrected mix or pure tests; the prior failed wave observation remains above.

After the early-wake/ramp/mix corrections, **32/32** lightweight performance tests passed: 13 scheduler/parser checks, 16 sustained planner/accounting checks and 3 fixture-recipe checks. New checks include early 0.17 ms wakeup reproduction, cancellation during that wait, cancelled ramp identity accounting, two-offers-per-student under fractional timing, exact continuous route offers and the fresh-scan overlap plan. Scheduler/planner/runner syntax checks and `git diff --check` passed. No native or long workload ran in this corrective slice.

## Snapshot report follow-up: interrupted sustained attempt

Source `c6c0b3e`, 2026-12-09: the fixed baseline run seeded/audited the exact
10k/100k/1m volume, with zero invalid rows and a 40,889 ms full audit. Its ramp
dispatched/succeeded on all 2,000 offers, two per each of 1,000 identities,
without drops or quota errors. The environment interruption cancelled the run
after 1,629,520 ms overall and 1,332,722 ms of hold. The sixty-minute gate is
**not complete**. No resource guard was triggered.

The full 900,094 ms clean phase offered 176,400 student and 3,600 teacher
requests. It dispatched 173,112 student and all 3,600 teacher requests, with
1,147 late and 2,141 in-flight student drops. Clean accepted p95 in milliseconds:
profile 137, attendance 289, lectures 249, scan/replay 183 and display 261.
All clean latency budgets passed, but 3,288 drops and 310 expiry responses
failed the unchanged offered-failure/exact-dispatch gates. There were no clean
429/503/504, other HTTP errors, transport errors or timeouts. This is not a
capacity acceptance result.

Reconciliation found 993 durable pairs, zero accepted missing, response-ID
mismatches or duplicates. It retained 118 first-failed/uncertain pairs with
later durable records after explicit replay. Seven pairs never obtained an
acceptance; after the fixed session deadline they continued producing expiry
responses. Aggregate timing cannot establish each pair's cause. Rejections
and uncertainty are not erased, sessions are not reopened, and attendance is
not granted automatically. The unfinished lower-rate phase's 108,846 student
and 4,535 teacher cancelled offers represent future work, not measured overload.

Owned PID checks found all four recorded API/Mongo PIDs gone. Private report
`/tmp/sih-final-sustained-snapshot-20261209.json`, SHA-256
`98ff188f1bd581424f0ed74c313e9ecbdad8ccc6fe02d83163ff32bb8a511b69`.
Follow-up measurement identified avoidable roster hydration/copying in student
lecture-page reads; its bounded optimization and verification are separate.
