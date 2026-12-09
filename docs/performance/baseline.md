# Final local baseline and infrastructure decision

Updated: 2026-12-09. The first sustained diagnostic used frozen application source at `4567866`;
follow-up query and scheduler tuning is recorded separately. This is an owned local diagnostic, not the selected production topology.
`releaseCapacityProven=false` remains mandatory.

## Measured environment and volume

Linux x64, AMD Ryzen 5 5600H, 12 logical CPUs and approximately 16 GB host RAM.
The host is shared; no dedicated CPU reservation or production sizing is implied.
Node 22.23.5, Mongoose 8.24.11 and MongoDB 8.2.6. Two API processes each have a
256 MiB Node heap limit; the harness has 384 MiB and the one-member owned MongoDB
fixture has a 0.25 GiB WiredTiger cache. Heap/cache limits are not total RSS limits.

Before timed burst traffic, native counts verified exactly **10,000 users,
100,000 lectures and 1,000,000 attendance records**. Full reference audits found
zero invalid attendance and zero invalid lectures. The 714-day fixture includes
owner/cohort/history skew and known zero-attendance histories. Setup took
107.015 s, including a 39.345 s full-reference audit. Setup is excluded from HTTP
latency, and QR sessions start only after it completes.

## Final no-fault classroom burst

Command: root `npm run --silent perf:local -- --scenario=classroom --volume=baseline --output=/tmp/sih-final-classroom-baseline-20261208.json`.

Twenty sessions each had 50 distinct students. The harness offered 1,000 new
scans over ten seconds, alongside 50 authenticated reads and 40 teacher display
polls. It used open arrivals, direct round-robin routing to the two owned APIs,
the unchanged signed-slot/60-second policy, and no mutation retries.

| Route | Offered / accepted | Accepted p95 | Result |
| --- | --- | --- | --- |
| New scan | 1,000 / 1,000 | 76.77 ms | Within 750 ms budget |
| Profile | 17 / 17 | 47.32 ms | Within 500 ms budget |
| Student attendance | 17 / 17 | 278.95 ms | Within 500 ms budget |
| Student lectures | 16 / 16 | 111.66 ms | Within 500 ms budget |
| Teacher display | 40 / 40 | 74.69 ms | Within 500 ms budget |

No scheduler drops, rate-limit/overload rejections, timeouts, expired scans or
other request errors occurred. Durable reconciliation found 1,000 rows, with zero
accepted missing, response-ID mismatches, duplicate pairs, failed/uncertain
committed pairs or unattempted committed pairs. All local burst gates passed.
Scan p99 was 164.99 ms; maximum observed scan concurrency was 18 requests, not
1,000 simultaneous in-flight requests. This burst alone is not a sustained-user
capacity proof or a linear throughput/headroom estimate.

## Additional final-source diagnostics

The serial 50/100/200-student matrix dispatched all 350 arrivals: 262 normal or
near-boundary captures were accepted and durably reconciled; all 88 deliberately
stale captures were rejected. All boundary captures were in the last 500 ms of
their signed slot. No drops, 429/503/504 responses, transport errors or durable
identity/loss/duplicate discrepancies occurred in that matrix.

One separate login run offered **60 journeys**, each comprising bootstrap,
password login and logout: all 180 HTTP steps succeeded, with login p95 290 ms.
It is a measured two-login-per-second exercise, not an unlimited login-storm claim.
Small recovery and fault-smoke checks are recorded in the final capacity evidence;
intentional fault failures remain failures in their offered denominators.

## Sustained run

The first fixed full-volume attempt was deliberately cancelled after 484.791 s
total because its read budget was persistently failing. It is **not a completed
60-minute hold or a capacity pass**. During 199.773 s of the clean phase, 3,055
attendance responses succeeded with accepted p95 **1,395 ms**; the student
scheduler also recorded 6,707 in-flight drops and 1,137 late drops before
cancellation. The much larger cancelled-arrival count represents future planned
work and must not be presented as measured overload.

Reconciliation still found all 1,000 durable pairs with zero accepted missing,
duplicate groups or response-ID mismatches. There were 333 initially failed
scan pairs with later committed records following explicit replay; the raw
report keeps that conservative first-attempt uncertainty rather than hiding it.

Two load-generator defects were also identified: a submillisecond early wake
could concentrate ramp requests onto an account, and synchronized journey
phases produced five-second single-route waves. The original result remains
valid report-wave stress evidence. Scheduler/ramp corrections and measured
report-query optimization are delivered; the declared 1,000 identities, 60-minute
hold, 15-minute 200-RPS validation and latency budgets are unchanged.

The cancelled raw report/log remains
`/tmp/sih-final-sustained-baseline-20261208.{json,log}`. A fresh result must be
recorded only after full execution. See [profile definitions](SUSTAINED.md).

## Infrastructure decision and remaining acceptance

The 2026-12-09 snapshot-report follow-up at `c6c0b3e` completed the full clean
fifteen-minute interval before an environment interruption cancelled the hold
at 1,332.72 seconds. Clean read p95 values improved to profile 137 ms,
attendance 289 ms, lectures 249 ms and display 261 ms; scan/replay p95 was
183 ms. However, 3,288 dropped student arrivals and 310 expiry responses failed
the arrival/failure gates. Only 993 pairs became durable; no accepted record
was missing or duplicated. This is a second cancelled failed diagnostic,
not sixty-minute completion. See [retained evidence](../verification/SUSTAINED-CAPACITY.md#snapshot-report-follow-up-interrupted-sustained-attempt).

The [lecture-read CPU slice](../verification/LECTURE-READ-CPU.md) then reduced
measured page read/conversion CPU by about 71% in a small same-fixture probe,
while preserving legacy casts/defaults and public DTOs. Its separate full-volume
thirty-second no-fault calibration still failed: 413 student drops, attendance
p95 556 ms and display p95 611 ms. It reconciled all 948 actually attempted new
scan pairs without loss or duplication; this does not represent 1,000 accepted
scans. Distributed CPU profiles do not establish a specific optional cache or
event-system fix. The earlier favorable burst remains historical bounded
evidence, not proof that the latest source meets sustained acceptance.

The measured burst does not justify adding Redis, a cache, an outbox/worker or
partitioning. Keep the existing indexed MongoDB/Express design unless a sustained
or final-topology bottleneck, or an approved durable event consumer, supplies a
concrete trigger. Passing a latency budget does not establish spare throughput;
retain the raw observed resource/queue evidence and repeat relevant workloads.

Provider, region, actual ingress, managed database size and monthly budget have
not been supplied. A defensible production cost/sizing estimate and reserve
decision therefore remain external work. Repeat the required workloads during
rolling API replacement and managed database failure, verify provider backup/PITR
and RPO/RTO, and resolve institutional/data/publication gates before release.

Raw burst report/log: `/tmp/sih-final-classroom-baseline-20261208.{json,log}`.
Serial native reports: `/tmp/sih-final-native-20261208-nqsw8dvi/`. These private
ephemeral files must be retained with any later acceptance review; no live
database, student data, infrastructure purchase or deployment was involved.
