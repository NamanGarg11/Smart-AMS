# Phase 10 local harness tooling slice — 2026-11-30

Scope: a bounded **nondeployment** diagnostic harness for two real API child processes, isolated synthetic fixtures and sanitized aggregate evidence. Phase 10 is not complete. No public service, actual environment file, external database, managed infrastructure purchase, real student data or new dependency was used.

Implementation: `apps/api/scripts/performance/` contains owned database/fixtures, monotonic open-arrival admission/accounting, a child IPC resource preload, controlled configuration and the runner. Root/API `perf:local` and `perf:test-fixtures` commands forward to it. [The runbook](../performance/LOCAL-HARNESS.md) records invocation, limits, outputs, unavailable metrics and remaining gates. Normal `npm test` includes only the light utility tests; native fixture/scenario commands remain manual.

## Checks observed by implementation agent

- New feature RED: missing harness utility modules, then expected assertion failures for no implementation. GREEN: eight `node --test apps/api/tests/performance.test.js` tests passed, covering late arrivals/no catch-up, exact-deadline boundary, in-flight admission, settlement before synchronous-dispatch rejection, invalid limits, accepted-only latency and honest failure denominators, scenario/output restrictions and child environment allowlisting.
- Review regression RED: absolute repository `new-source.js` was incorrectly accepted because a directory URL retained a trailing slash; normalization and explicit absolute README/new-source rejection checks now pass. Ignored `artifacts/` remains permitted; existing output files cannot be overwritten because creation uses `wx`.
- Native fixture RED: a newly added real model validation check exposed the original `.invalid` synthetic email suffix as incompatible with the existing model regex. The fixture now uses reserved `example.com` addresses; model validation and bcrypt comparison passed.
- `npm run --silent perf:test-fixtures` passed with an owned small native replica set: foreign-handle and nonempty reseed refusal, expected defaults/counts, valid refs, unique student/lecture rejection, durable response ID reconciliation, failed/uncertain committed writes and unattempted committed rows accounted separately. The same command passed with hostile synthetic DEBUG/MONGOMS system-binary/Mongo URI/dotenv overrides; no external target was used.
- Focused SIGINT proof spawned the native fixture command (signal after 800 ms) and main harness (signal after eight seconds), serially. Each exited 1 without stderr, removed all newly owned run directories and completed cleanup. The main harness returned parseable cancellation JSON; both reported API PIDs no longer existed. No broad process kill was used.
- Runtime download is now disabled after inherited MMS overrides are removed and before package evaluation. The installed package's supported `MONGOMS_RUNTIME_DOWNLOAD` setting is used. The cached 8.2.6 binary is required; shared cache contents were not changed to simulate a miss. Final unit/native/signal checks include this guard.

## Independent verification on the final harness source

The independent verifier reran both scenarios after the output-path normalization, explicit missing-read-p95 failure, cache-only first-import isolation and cancellation fixes. Eight utility tests, native fixtures under hostile inherited configuration, API 198/web 13 tests, root API→web typecheck, strict zero-warning lint and planner contract/drift checks passed. No implementation changed during verification: the verifier compared SHA-256 hashes for 220 source/configuration files before and after the checks.

Focused final-source SIGINT verification returned parseable cancellation JSON and exit 1, removed every observed owned child (including both API processes) and left no run directory. Exclusive-output verification retained an existing sentinel unchanged and returned exit 1 with `OUTPUT_NOT_CREATED`. An initial temporary verifier `/proc`-stat driver error left one owned directory; the verifier removed exactly that directory, corrected its driver and reran the signal proof successfully. This was a verification-driver failure, not a passing harness run.

Both final reports were mode 0600, with no matches for Mongo URIs, emails, raw ObjectIDs, cookies or signing keys in the verifier's sanitization checks. Reported API PIDs no longer existed and owned run directories were empty. Raw reports, logs, synthetic fixtures and temporary verifier code are not committed.

Runs were serial, without concurrent browser/Next builds. Host: Linux x64, Ryzen 5 5600H, 12 logical CPUs, 16.05 GB RAM; the classroom report observed about 4.53 GB available RAM and 11.78 GB swap occupied. Versions: Node 22.23.5, MongoDB 8.2.6, Mongoose 8.24.11. Bounds: parent heap 384 MiB; each child heap 256 MiB; Mongo WiredTiger 0.25 GiB. These are not provider/cgroup resource reservations.

| Observation | Small diagnostic | Classroom arrival sample |
| --- | ---: | ---: |
| Synthetic users / lectures / historical attendance | 22 / 6 / 30 | 1,020 / 60 / 1,500 |
| Offered/dispatched/newly accepted scans | 20 / 20 / 20 | 1,000 / 1,000 / 1,000 |
| Scan p50 / p95 / p99 (ms) | 21.66 / 40.76 / 45.22 | 17.89 / 25.68 / 35.14 |
| Offered authenticated reads / successful reads | 50 / 50 | 50 / 50 |
| Profile / own attendance / own lectures p95 (ms) | 14.13 / 18.07 / 23.25 | 18.00 / 15.40 / 29.94 |
| Teacher display offered / successful polls | 4 / 4 | 40 / 40 |
| Scan dropped / 429 / 503 / timeout / expired / other errors | 0 / 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 / 0 |
| Durable distinct scan records / missing / duplicate groups | 20 / 0 / 0 | 1,000 / 0 / 0 |
| Response identity mismatches / failed-or-uncertain committed / unattempted committed | 0 / 0 / 0 | 0 / 0 / 0 |
| Valid at capture / dispatch / completion | 20 / 20 / 20 | 1,000 / 1,000 / 1,000 |
| `localBudgetsPass` / `releaseCapacityProven` | true / false | true / false |

The diagnostic ran 11:13:21–11:13:34 UTC and the classroom 11:13:41–11:14:02 UTC on 2026-11-30. Local report basenames were `sih-perf-independent-diagnostic-1796037184.json` and `sih-perf-independent-classroom-1796037184.json`; their SHA-256 digests were `674911b42a71e4d13791ed6d6b66f7ceb7b1a294dc3d0e68e7ba352a7d381e2f` and `c70e489eb1571adbaf015ada20d316b31fab400d4ce506f0ebb14cb4e7f9abc7`. These final-source results supersede earlier implementation-agent samples. The classroom offered 100 scan arrivals/second for ten seconds and achieved 99.91 scan responses/second over measured elapsed time, alongside five authenticated reads/second and scheduled teacher polls. This does not represent 1,000 users held active or a 200-RPS mixed interval.

Both samples exercised real CSRF/bootstrap/login, cross-process authenticated session/revocation, durable replay and Stop-replay identities and single API SIGTERM/surviving authenticated-read smokes. The classroom reached both API PIDs (561/564 requests), with observed RSS maxima 166.56/165.44 MB and cumulative sampled CPU user+system about 6.12/6.34 seconds. Maximum observed one-second interval event-loop p95 was 25.28/31.67 ms; maximum sampled delay was 41.39/208.54 ms including startup/login. Mongo resident memory was 211 MiB, cache 11.46 MB of 268.44 MB, current connections 21. These are samples, not full workload resource attribution.

The representative student/lecture lookup used the unique student/lecture index (one key/document examined); completed student-roster and teacher-history probes used their named compound indexes (three keys/documents examined each). Explain output retains only index names, execution counts/time and collection names. It omits filters, identifiers and row content. Pool waits, Mongo process CPU, disk IO attribution, managed failover and provider recovery remain unavailable. Readiness during drain was not observed because the listener closed; SIGTERM smoke does not prove drain under sustained in-flight load.

## Remaining work and rollback

Full 10k/100k/1m synthetic volume and realistic skew; 1,000 active users for 60 minutes; 15 minutes at the declared 200-RPS mix; 50/100/200-student, near-boundary and slow-mobile cases; auth/limiter pressure; full pool/IO metrics; managed replica-set failure/recovery; sizing/headroom/cost and final-topology release retests remain open. No Redis/cache/worker or provider decision is justified by this slice. `releaseCapacityProven` is always false.

Rollback removes the harness scripts/tests/commands/docs only; no product route or schema was changed. Owner: repository maintainer. Cleanup affects only the harness-owned API children, replica set and temporary directory. Privacy/data/publication and deployment approvals remain separate unresolved gates.

Subsequent bounded slice: [full-volume fixtures and strict per-route gates](PHASE10-FULL-VOLUME.md) were delivered and independently verified later on 2026-11-30. That evidence advances the full-volume fixture item above; the smaller datasets and measurements in this historical report remain unchanged. Sustained-load, managed recovery and release-capacity gates remain open.

Subsequent recovery preparation: [small owned synthetic logical recovery](LOCAL-RECOVERY.md) was independently verified separately from load testing. It advances local archive/restore evidence only; provider backup/PITR, full-volume recovery, agreed RPO/RTO and full M4 acceptance remain open.
