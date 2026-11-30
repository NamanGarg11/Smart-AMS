# Phase 10 full-volume synthetic fixture evidence — 2026-11-30

This bounded slice extends the isolated local harness with an explicit `--scenario=classroom --volume=baseline` profile. It does not complete Phase 10 or prove release capacity. No deployment, real student data, actual environment configuration, external database or new dependency is involved. The existing diagnostic and classroom defaults remain small.

The fixed pre-load targets are 10,000 users (20 teachers, 1,000 live students and 8,980 archive students), 100,000 lectures (20 scheduled and 99,980 completed) and 1,000,000 unique historical attendance pairs. The live 20×50 cohorts receive substantial bulk history; archive users belong to separate cohorts so live QR rosters remain 50. Details, deterministic skew/date recipe, native audit limits and output handling are in the [runbook](../performance/LOCAL-HARNESS.md).

Implementation validation:

- Config acceptance was tested red first: explicit classroom/baseline failed with `Invalid harness option`, while the original eight utility tests passed. The implementation then passed all nine tests.
- Streaming arithmetic/ID/batch tests initially failed because the volume module was absent. A subsequent regression test caught constant attendance/offsets within a live cohort before the cycle rotation fix. All 12 initial harness utility/recipe tests passed, including exact million-row arithmetic, all 469 cohorts, bounded batches, deterministic distinct IDs and complete live roster attendance coverage.
- `npm run --silent perf:test-fixtures` passes the original owned/default-password/unique/reconciliation checks and an internal miniature (48 users, 424 lectures, 600 attendance), space/ownership/count guards, schema validation samples and full native reference/cohort/roster audit. Arbitrary target sizes are not exposed by the CLI.

The first full-profile attempt reached exact 10,000/100,000/1,000,000 pre-load counts in about 58 seconds, then failed the native audit at its unchanged 120-second aggregation bound (Mongo code 50). QR sessions/API traffic had not started; this is not evidence of an API capacity failure. The owned database was cleaned up. Investigation found foreign projection pipelines prevented Mongo equality-lookup optimization; removing those projection pipelines retains all checks and the 120-second limit. The miniature audit passes with the revised query shape. The initial successful implementation run below then completed; later independent verification exposed the combined-read gate limitation described after these measurements. Native JSON artifacts and owned database/cache files remain outside Git; report artifacts are sanitized aggregate measurements.

Initial successful implementation run (before the stricter per-route gate): `npm run --silent perf:local -- --scenario=classroom --volume=baseline --output=/tmp/sih-full-volume-implementer-final-20261130.json`, 2026-11-30 11:31:43–11:33:40 UTC (117.456 seconds through report generation; cleanup then exited zero). Node v22.23.5, MongoDB 8.2.6, Mongoose 8.24.11, Linux x64, Ryzen 5 5600H / 12 logical CPUs, 16,054,071,296 bytes host memory. No other test/build/performance workload ran concurrently in this implementation verification.

| Measurement | Actual result |
| --- | --- |
| Counts before timed load | 10,000 users / 100,000 lectures / 1,000,000 attendance |
| Seed including validation/audit/distribution/storage | 97,369.35 ms |
| Full attendance + lecture reference audits | 34,864.69 ms, zero invalid rows/lectures, 120,000 ms cap per aggregation |
| Added historical lectures | 19,988 live cohort / 79,952 archive cohort |
| Known zero-attendance completed lectures added | 24,985; legacy unknown/cancelled additions both zero |
| Historical date window | 714 days, consistent in definition and configuration |
| Selected live student attendance, min/median/max | 200 / 202 / 202 (20 samples before load) |
| Selected live student completed roster lectures, min/median/max | 1,001 / 1,001 / 1,002 (20 samples) |
| Live teacher completed lectures, min/median/max | 4,318 / 4,390 / 7,988 (20 samples) |
| Mongo data / storage / index bytes before load | 852,245,189 / 132,665,344 / 305,295,360 |
| Storage + index bytes before load | 437,960,704 |
| Disk available before seed | 331,027,206,144 bytes; required 5,368,709,120 |
| Parent maximum RSS / configured heap cap | 148,267,008 bytes / 384 MiB |
| API maximum observed RSS | 164,458,496 and 165,871,616 bytes (256 MiB heap cap each) |
| Mongo sampled resident / WiredTiger cache bytes | 577 MiB / 217,322,061 of 268,435,456 |
| Cgroup current / peak / maximum | unavailable (`null`), host files absent; no provider reservation inferred |

| Timed route | Accepted/offered | Accepted p95 |
| --- | --- | --- |
| Attendance scan | 1,000 / 1,000 | 25.78 ms |
| Authenticated profile | 17 / 17 | 14.65 ms |
| Student attendance history | 17 / 17 | 165.23 ms |
| Student lecture history | 16 / 16 | 420.15 ms |
| Teacher display/status | 40 / 40 | 33.27 ms |

All scan/read/display arrivals dispatched; there were zero scheduler drops, 429/503 responses, scan expirations, timeouts or other scan errors. Scan p50/p99 were 18.00/35.42 ms and achieved rate was 99.99 RPS against 100 offered RPS. All 1,000 scan payloads were valid at capture, dispatch and completion. All 1,000 accepted responses reconciled to exactly one durable matching row; missing, duplicate, response identity mismatch, uncertain committed and unattempted committed counts were zero. Login/CSRF, cross-process sessions/revocation, replay/Stop identity and survivor reads passed. One API gracefully exited with a 33.01 ms observed drain; in-flight drain under load remains unproven.

The three existing query probes used `studentId_1_lectureId_1` (one key/document for one result), `roster_student_completed_date` and `teacher_completed_date` (20 keys/documents for 20 results each); reported execution times were 0 ms at Mongo's millisecond resolution. These explain probes are not additional teacher report endpoint latency measurements. The then-current six local gates and `localBudgetsPass` were true; that version checked the combined mixed-read p95 and could hide an individual route over budget. `releaseCapacityProven` was false.

The measurement retains the existing ten-second 1,000-scan arrival burst, five authenticated reads per second, teacher display polling, session issuance, 60-second QR validity, default quotas, two API children, parent/child heap limits, Mongo cache limit, durable reconciliation and three query-plan probes. QR sessions begin after full seeding and auditing. A completed full fixture plus this short burst is not the 60-minute hold or 15-minute 200-RPS mix.

Remaining gates include sustained load, class-size/boundary/slow-client matrices, complete driver/Mongo/IO metrics, managed replica-set failure/recovery, final topology retest and infrastructure sizing/cost/headroom. `releaseCapacityProven` remains false.

Audit optimization reference: [MongoDB aggregation optimization and EQ_LOOKUP conditions](https://www.mongodb.com/docs/manual/core/aggregation-pipeline-optimization/). The code 50 diagnosis is measured; the optimizer explanation is based on the documented exclusion of foreign pipelines.


Independent verification of that source again seeded exactly 10,000 users / 100,000 lectures / 1,000,000 attendance and accepted all 1,000 scans (p95 27.08 ms) and all 50 mixed reads. Student lecture history nevertheless had p95 **717.50 ms**, exceeding the 500 ms route budget while the combined-read gate still returned true. This is an observed local read bottleneck plus a gate-accounting defect; the old true gate does not establish per-route performance or capacity.

The correction changes only harness measurement: a small pure helper now requires finite accepted p95 ≤500 ms for each profile, student attendance, student lecture and teacher display/status GET route. Per-route booleans appear as `readP95Gates`, their conjunction controls `gates.readsP95`, and `combinedReadStats` retains the original 50-request aggregate for comparison. Empty route sets and routes with no accepted samples fail. No endpoint, index, quota, request deadline or QR grace policy changed. A regression fixture with 99 fast reads plus one 800 ms route demonstrates the combined p95 can be 10 ms while the per-route gate must fail; threshold equality and no-sample cases also pass their checks. All 13 focused tests, owned default/miniature native fixtures, root typecheck and lint passed serially before the final full-profile measurement.

Final implementation run with per-route gates: `npm run --silent perf:local -- --scenario=classroom --volume=baseline --output=/tmp/sih-full-volume-route-gates-20261130.json`, 2026-11-30 11:40:19–11:42:21 UTC (122.221 seconds through report generation, followed by successful cleanup/exit zero). Checks and this run executed serially. Exact pre-load counts remained 10,000 / 100,000 / 1,000,000; seeding plus validation/audit/distribution took 102,052.19 ms, including 36,204.20 ms for full reference audits with zero invalid attendance/lectures. The same 714-day history and selected student/teacher count distributions above were confirmed.

| Final timed route | Accepted/offered | Accepted p95 | Route budget |
| --- | --- | --- | --- |
| Attendance scan | 1,000 / 1,000 | 28.07 ms | ≤750 ms: pass |
| Authenticated profile | 17 / 17 | 16.55 ms | ≤500 ms: pass |
| Student attendance history | 17 / 17 | 187.83 ms | ≤500 ms: pass |
| Student lecture history | 16 / 16 | 468.48 ms | ≤500 ms: pass |
| Teacher display/status | 40 / 40 | 37.55 ms | ≤500 ms: pass |

All four emitted `readP95Gates` were true and combined accepted read p95 was 459.72 ms. All six top-level gates and `localBudgetsPass` were true for this particular final run. Every scan/read/display arrival dispatched, all 1,000 accepted scans reconciled, and there were no drops, scan errors, uncertain writes or reconciliation mismatches. The three probes retained their same indexes and 1/20/20 key/document examination counts.

Final parent peak RSS was 152,260,608 bytes; API maximum observed RSS was 168,091,648 / 168,214,528 bytes. Mongo sampled resident memory was 598 MiB and cache usage was 202,631,191 / 268,435,456 bytes. Measured pre-load data/storage/index bytes were 852,245,189 / 132,657,152 / 309,211,136 (441,868,288 storage plus indexes). Available disk before seeding was 331,234,684,928 bytes. Cgroup values remained unavailable. These measurements do not establish reserved provider capacity or production sizing.

The final run's lecture-history p95 below 500 ms does not resolve or erase the earlier independent 717.50 ms observation. No application performance change was made: investigating that variation/bottleneck and satisfying sustained-load/final-topology gates remain open. `releaseCapacityProven=false` throughout.

## Independent verification of the final source

The final independent run used `npm run --silent perf:local -- --scenario=classroom --volume=baseline --output=/tmp/sih-full-final-independent-20261130-1158.json` on 2026-11-30, 11:43:24.613–11:45:22.171 UTC (117.558 seconds through report generation, followed by successful cleanup). Utility tests passed 13/13, owned/default and miniature native fixtures passed (48 users / 424 lectures / 600 attendance for the miniature), API tests passed 203/203, web tests passed 13/13, and root typecheck, strict zero-warning lint and planner contract/drift checks passed. Checks and the full scenario ran serially. The verifier hashed 15 source/configuration files before and after; the unchanged aggregate SHA-256 was `9fec1886ee5192e127575da285eea108486f7bb1302eb5c06338dcec720aa99e`.

| Final independent measurement | Actual result |
| --- | --- |
| Counts before timed load | 10,000 users / 100,000 lectures / 1,000,000 attendance |
| Seed including validation/audit/distribution/storage | 97,502.162 ms |
| Full native reference audits | 35,906.677 ms; zero invalid attendance / lectures |
| History days; selected student attendance min/median/max | 714; 200 / 202 / 202 |
| Selected student completed roster lectures min/median/max | 1,001 / 1,001 / 1,002 |
| Selected teacher completed lectures min/median/max | 4,318 / 4,390 / 7,988 |
| Attendance scan accepted/offered; p50 / p95 / p99 | 1,000 / 1,000; 22.14 / 38.06 / 53.13 ms |
| Profile accepted/offered; p95 | 17 / 17; 19.25 ms |
| Student attendance accepted/offered; p95 | 17 / 17; 203.08 ms |
| Student lectures accepted/offered; p95 | 16 / 16; 473.03 ms |
| Teacher display accepted/offered; p95 | 40 / 40; 46.41 ms |
| Combined read accepted p95 (informational) | 436.43 ms |
| Mongo data / storage / index bytes before load | 852,245,189 / 132,804,608 / 293,478,400 |
| Storage + index bytes before load | 426,283,008 |
| Disk available before seed | 331,224,141,824 bytes; required 5,368,709,120 |
| Parent maximum RSS / configured heap cap | 152,485,888 bytes / 384 MiB |
| API maximum observed RSS | 166,543,360 / 169,541,632 bytes; 256 MiB heap cap each |
| Mongo sampled resident / cache bytes | 567 MiB / 215,691,513 of 268,435,456 |
| Cgroup current / peak / maximum | unavailable (`null`); no provider reservation inferred |

All four strict `readP95Gates`, all six top-level local gates and `localBudgetsPass` were true. The scan arrival rate was 100 offered RPS for ten seconds and 99.93 achieved RPS. All 50 authenticated reads and 40 display polls dispatched and succeeded. There were zero scheduler drops, 429/503 responses, timeouts, expired scans or other route errors. Every scan was valid at capture, dispatch and completion. All 1,000 accepted scans reconciled to exactly one durable matching record, with zero missing rows, duplicate groups, response identity mismatches, failed-or-uncertain committed writes or unattempted committed writes.

CSRF/login, cross-process session/revocation, replay/Stop identity and survivor-read smokes passed. The observed single-API SIGTERM drain was 33.85 ms; sustained in-flight drain remains unproven. Query probes retained the same indexes and 1/20/20 key/document examination counts, with 0 ms reported at Mongo's millisecond resolution. Every owned run directory and observed owned process was gone after cleanup, including both API PIDs. The report and verification logs were mode 0600; sanitization checks found no Mongo URI, raw ObjectID, email, cookie or signing-key value. Aggregate report SHA-256: `a6fb170012781023f9a33c9c37923ae5c9f6f6df3a564bc20989a866c5206ebc`. Raw reports, logs, temporary verifier code, database/cache files and row data remain outside Git.

These independent measurements supersede implementation samples for this source. The earlier 717.50 ms lecture-history observation remains unresolved: a later pass with unchanged product code does not establish stable capacity. Full M4/Phase 10 acceptance, the 60-minute 1,000-user hold, 15-minute 200-RPS mix, class/boundary/slow-client and auth-pressure matrices, complete pool/CPU/IO metrics, managed/final-topology recovery and sizing/cost/headroom remain open. `releaseCapacityProven=false`; no deployment or infrastructure decision occurred.

## Subsequent bounded query diagnosis

The measurements above remain historical evidence for the full-volume fixture/read-gate source. The subsequent [student lecture query slice](STUDENT-LECTURE-QUERY.md) independently reproduced the exact endpoint full scan and compared the schema-existing cohort index on one newly seeded full fixture. Page documents examined fell 100,000→2,006 with identical ordered DTOs; warm six-sample default HTTP p95 fell 400.56→29.78 ms. Its following burst accepted/reconciled all 1,000 scans (p95 12.99 ms), with student lecture p95 28.91 ms and all local gates true. That evidence records the external comparator/reproduction limits and confirms no real-database migration or deployment. Stable capacity, sustained-load, managed/final-topology recovery and full M4/Phase 10 acceptance remain open; `releaseCapacityProven=false`.

The later [small owned synthetic logical recovery slice](LOCAL-RECOVERY.md) supplies independent local archive/restore and retained-session/Stop-identity evidence. It does not test recovery of this full-volume fixture or close provider backup/PITR, agreed RPO/RTO or release gates.
