# Student lecture-page CPU optimization

Date: 2026-12-09. Bounded implementation; sustained acceptance remains open.

The [interrupted sustained run](SUSTAINED-CAPACITY.md#snapshot-report-follow-up-interrupted-sustained-attempt)
completed its clean fifteen-minute interval within read-latency budgets but
dropped 3,288 student arrivals. The API processes also observed event-loop
delays above 300 ms. These observations prompted investigation, not a capacity
pass or an automatic cache/infrastructure addition.

Student lecture pages previously hydrated every frozen roster identity and
then deep-copied the roster before removing it from the public result. The
list query now excludes roster names, employee IDs and emails and uses a lean
read. The shared projection hydrates top-level metadata only, preserving
Mongoose's scalar/date/default behavior without creating embedded documents
for normal ObjectId rosters. Rare legacy roster IDs requiring casting fall
back to the original full hydration. Teacher and mutation query paths keep
their existing hydration. Authorization, query filters, ordering, pagination,
denominators and wire DTOs are unchanged.

A real MongoDB regression compares hydrated and projected results, then the
actual student HTTP response. It covers present/late counts, an outsider record,
empty frozen enrollment, missing defaults/date, explicit nulls, string dates,
numeric metadata and a string roster ID. Initial plain-object support failed
with `lecture.toObject is not a function`. Independent review then identified
that `applyDefaults` alone skips the Date cast; the expanded regression failed
before top-level hydration was retained. Final focused checks passed 35/35.
Logs: `/tmp/sih-lean-lecture-red.log`, `/tmp/sih-lean-legacy-red.log` and
`/tmp/sih-lean-lecture-final-green.log`. Strict typecheck passed.

## Small owned measurement

A separate disposable fixture used 50 synthetic students and ten frozen
lectures per page. Each variant read/normalized 100 pages serially after three
warm-ups. All public-field/eligibility oracles matched. This measures a query
and conversion hotspot, not end-to-end HTTP, sustained throughput or production.

| Variant | CPU ms | Wall ms |
| --- | --- | --- |
| Full hydration | 1,091.48 | 944.58 |
| Projected full hydration | 775.18 | 744.56 |
| Lean projection alone, before compatibility correction | 254.32 | 267.09 |
| Lean projection plus top-level hydration, shipped approach | 319.41 | 331.28 |

The final shape reduced measured CPU by about 71% against full hydration.
The smaller lean-only number is not claimed as the delivered result. Private
one-off probe source: `/tmp/sih-lecture-hydration-probe-20261209.mjs`; results:
`/tmp/sih-lecture-hydration-final-20261209.log`. Retain both privately with this
measurement; the committed owned runner supplies full-volume HTTP calibration.

## Full-volume calibration

The [owned runner](../performance/STUDENT-REPORT.md) now follows its report
stress wave with a fixed thirty-second no-fault mix: 196 student + 4 teacher
requests/second, 1,000 student identities, 20 displays, existing 64/8 in-flight
caps and unchanged signed-slot/sixty-second session policy. It retains drops,
route offered denominators and first-scan durable reconciliation. This is a
diagnostic and cannot substitute for the sixty-minute hold.

The first revised-source calibration completed and cleaned up, but **failed**
capacity budgets. All 1,000 identities dispatched work; 5,467/5,880 student and
120/120 teacher requests dispatched. There were 110 late and 303 in-flight
drops. Accepted p95: profile 277 ms, attendance 556 ms, lectures 421 ms,
scan/replay 459 ms (new scans 493 ms), display 611 ms. All dispatched HTTP calls
succeeded; zero expired scans, quota/overload errors, transport errors or
timeouts occurred. Reconciliation found 948/948 attempted new pairs durable,
zero accepted missing, duplicates, identity mismatch or uncertainty. The other
52 students did not get an admitted scan; successful other work is not a scan
acceptance. The preceding report-only stress wave also failed (540/1,000
dispatched, p95 893.13 ms). No favorable before/after HTTP claim follows from
these separate shared-host observations.

Private report: `/tmp/sih-student-report-4U7P3d/report.json`, SHA-256
`25601f9f29cdf99a8761f0eac474d35dcf883fa8003ebbc21e85dc2a83b7ffef`.
## Additional CPU diagnosis

Two disposable API processes were profiled through private `/tmp` harness
copies with Node's CPU profiler enabled. Application files/configuration were
not changed for this diagnosis. Profiling changes timing; these observations
are not acceptance measurements or an HTTP before/after comparison.

About 32–33% of sampled time was idle; Mongoose accounted for about 15.5%,
the MongoDB driver 13%, BSON 5.3–5.4%, and application frames 3.2% of all samples.
No single application frame established a specific Redis/cache/event-system
fix. The instrumented mix also failed its budgets. No optional infrastructure
is added based on this distributed profile alone.

Private profile directory: `/tmp/sih-api-cpu-2vvh18bd/`. Raw profile hashes:
`b6ea459b657da884ced6786e133e5d6741ad5df7897343374973dc6916e8a4a9`
and `3e416cceb6c99e70285625b89fd8aa11fdf9548ea06f144b79ede5cca03d3fd4`.
The instrumented aggregate report `/tmp/sih-student-report-2FOJjk/report.json`
has hash `370475cc7b2525a31209869aba5e1adedeeeeac063d6c35bc9f0948d96511e44`.
The one-off small probe source hash is
`bfe06e6e307414cc33b8387583a9f4cff9e27585e652e1e566631915b9491e6e`.

## Integrated verification and limits

Fresh root `npm test` recheck passed **425/425 API** and **14/14 web** checks,
log `/tmp/sih-lean-final-recheck-tests-20261209.log`. Strict root typecheck,
contract drift and zero-warning lint passed; logs use
`/tmp/sih-lean-final-verified-{types,contract,lint}-20261209.log`.

The preceding full run had one CSRF quota-window test return 503 instead of 200
(424/425). Its isolated eight-test suite and the full recheck then passed.
No authentication behavior was changed for that unreproduced failure; retain
`/tmp/sih-lean-final-verified-tests-20261209.log` and
`/tmp/sih-bootstrap-rollover-repro.log` for future stability investigation.
Independent final review of the application and owned diagnostic is clear.
Production browser verification passed **95/95** against the unchanged configured
frontend build recorded in the report-query slice, log
`/tmp/sih-lean-final-browser-20261209.log`. As in that slice, most journeys use
synthetic intercepted API responses; real HTTP/MongoDB checks cover the backend
lecture-page regression and the browser auth journey uses the real API.

The target hosting/hardware question is still unanswered; no production sizing,
full-hour completion or capacity acceptance is claimed. Retain all failed
calibrations when comparing future source/resource changes.
