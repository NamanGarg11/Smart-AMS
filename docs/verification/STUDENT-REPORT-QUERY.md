# Student report query optimization and consistent reads

Date: 2026-12-09. Bounded implementation; production and sustained acceptance
remain separate. `releaseCapacityProven=false`.

## Problem and change

The cancelled sustained attempt exposed attendance-history p95 around 1.4 s,
above the unchanged 500 ms read budget. Native full-volume diagnostics isolated
the statistics pipeline: it performed 1,002 correlated attendance lookups for
one student's eligible lectures. Adding a projection alone did not improve
the original history pipeline, so projection is not claimed as the latency fix.

Student reports now compute attended totals in the existing attendance/history
aggregate and use an indexed lecture count for the denominator. Missing
attendance still counts as absence. History ownership remains based on
`Attendance.teacherId`; statistics ownership remains based on `Lecture.teacherId`.
Date/filter behavior, frozen eligibility, orphan/deleted/legacy history, nullable
fields, pagination and coverage retain their original DTO semantics. No cache,
new index, schema change or report-policy change is introduced.

The denominator, history/attended totals and legacy count execute sequentially
in one MongoDB snapshot session, always ended in `finally`. Independent reads
can race with Stop: a deterministic real-HTTP/MongoDB test reproduced 0 total,
1 present and -1 absent before the snapshot fix. With the fix it sees a
consistent pre-Stop 0/0 report; the next request sees the committed 1/1 report.
Failure cleanup is checked separately. Counts are not clamped to conceal races.

Snapshot reads outside transactions require MongoDB 5.0+ with compatible server
configuration, as described in the [MongoDB snapshot documentation](https://www.mongodb.com/docs/v8.0/reference/read-concern-snapshot/).
The local fixture uses MongoDB 8.2.6. Verify the managed deployment version and
feature compatibility before rollout; no inconsistent fallback is provided.
Existing database execution and HTTP response limits remain in force.

## Verification

`node --test tests/student-report-queries.test.js tests/student-report-runner.test.js`
passed **8/8**. The suite includes the original-pipeline oracle, owner mismatch,
missing attendance, nullable/orphan/deleted/legacy/date/filter cases, absence
of per-lecture attendance lookups, Stop race and failure cleanup, plus private
diagnostic file handling/refusal. Red evidence:
`/tmp/sih-report-snapshot-red.log`; green evidence:
`/tmp/sih-report-snapshot-green.log`.

Independent review identified that a deployment URI's `readConcernLevel=majority`
could override the driver's snapshot-session default. The real fixture was
configured with that URI setting; the Stop race reproduced again before the fix.
All three queries now explicitly request `snapshot`, and the same **8/8** checks
pass with the override present. Logs:
`/tmp/sih-report-readconcern-{red,green}.log`. This is a tested correctness fix,
not reliance on a deployment-default assumption.

The [owned diagnostic](../performance/STUDENT-REPORT.md) compares original and
current native pipelines on the same new fixture and performs a real two-API
HTTP calibration. It creates private reports exclusively, accepts no target
arguments, and attempts every owned cleanup independently. Historical HTTP
before/after runs use separately seeded recipe-equivalent fixtures; they are
not a same-fixture HTTP A/B or a production estimate.

## Measured calibration, with limitations

All HTTP calibrations offered 1,000 distinct students over five seconds at
200 requests/second to the report route, capped at 64 in flight. All used
10k/100k/1m recipe-equivalent synthetic volume. Different HTTP rows below used
separate owned fixtures and shared-host conditions; they are not a causal A/B.

| Implementation | Dispatched / accepted | Late / in-flight drops | Accepted p95 | Offered failure |
| --- | --- | --- | --- | --- |
| Original correlated statistics | 283 / 283 | 101 / 616 | 1,507.37 ms | 71.7% |
| Optimized independent reads, before consistency fix | 992 / 992 | 8 / 0 | 154.43 ms | 0.8% |
| Optimized snapshot reads, default concern | 950 / 950 | 23 / 27 | 381.69 ms | 5.0% |
| Final explicit snapshot reads | 982 / 982 | 18 / 0 | 257.66 ms | 1.8% |

The faster independent-read variant is **not shipped** because it can report
inconsistent counts. Snapshot correctness is retained. The snapshot native
comparison used one fixture for original and new pipelines: old statistics
p95 131.65 ms versus combined history/attended totals 12.75 ms and indexed
denominator 7.37 ms (eight warm samples each). This native comparison does not
include full snapshot-session HTTP overhead. Complete DTO equality passed for
one live student in each of 20 cohorts. Cleanup completed, with no HTTP errors
among dispatched requests. All four calibrations fail the unchanged <0.1%
offered-failure gate and are not sustained acceptance.

Private artifacts and SHA-256:

- Original HTTP: `/tmp/sih-student-report-query-before-20261209.json`,
  `ae0881602e81b34adf3838cc0a8a57a5303743b0d9debdb81ea3ed8df57d92f5`.
- Pre-snapshot optimization: `/tmp/sih-student-report-query-after-20261209.json`,
  `95f4306d162bb21a60c50acbb73ef07ef12c6dd43881d89e91ece20f83e29ee9`.
- Snapshot/default concern: `/tmp/sih-student-report-NdLpo1/report.json`,
  `e38c9a0884277ac4f95999a6df21dae7ba021cae96ea058b3185f504eb1ed047`.
- Final explicit snapshot: `/tmp/sih-student-report-wUlQzt/report.json`,
  `e51ce28a9a1c730f3651b43132901e80e9e97919e3e08d7c7cb7ed039ecf86fa`.

The final explicit-concern run completed and cleaned up successfully. Its
same-fixture original statistics p95 was 121.00 ms; current combined history/
attended totals was 11.31 ms, denominator 3.47 ms and legacy count 2.72 ms.
The 20-cohort DTO oracle remained equal. All 982 dispatched HTTP requests
returned success, with zero in-flight drops/HTTP errors; 18 late arrivals remain
failures in the offered denominator. Maximum in-flight was 49. These numbers
describe a short single-route stress calibration, not 1,000 simultaneous
requests or a completed sustained-user test. Hashes of 242 source/configuration
files remained unchanged through the final run.

Fresh root `npm test` passed API **424/424**, web **14/14**; contract drift,
strict typecheck, zero-warning lint and configured-origin production build passed.
Logs use `/tmp/sih-report-final-{tests,contract,types,lint,build}-20261209.log`.
Independent final review is clear after the URI regression fix. Fresh production
Chromium checks passed **95/95** (including accessibility/lab and real auth
integration), log `/tmp/sih-report-final-browser-20261209.log`. Most other
browser journeys use synthetic intercepted API responses; the API suite supplies
their real HTTP/MongoDB correctness coverage. The full sustained rerun remains
pending here.
