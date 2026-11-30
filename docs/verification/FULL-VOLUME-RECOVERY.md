# Fixed full-volume local logical recovery

Date: 2026-11-30. Scope: an explicit fixed baseline extension to the [owned small recovery diagnostic](LOCAL-RECOVERY.md), with synthetic fixtures only. An independent actual full-volume run passed against the frozen implementation. This remains a bounded local implementation slice. No deployment, provider recovery/PITR, production RPO/RTO, release capacity or full M4/Phase 10/12 acceptance is claimed. `releaseCapacityProven=false` remains explicit. See the [runbook](../performance/LOCAL-RECOVERY.md).

The sole opt-in is `npm run --silent recovery:local -- --volume=baseline`. It selects the existing 20×50 recipe and full native role/reference/roster audit: exactly 10,000 users, 100,000 lectures and 1,000,000 attendance rows before source HTTP, then exactly 1,000,001 attendance rows after the fresh scan. The default remains 2×10. Unknown, duplicate, URI, target, archive, output and sizing options fail before database work. Full recovery is manual, separate from default CI and the small integration suite.

Both databases use the private ownership factory with actual TTL disabling checked. Source API drain and parent disconnect precede capture. The canonical typed EJSON archive retains streaming/backpressure, at most 1,000-row inserts, private file modes, immutable source-bound manifest, file digest/parse/count preflight before any target inserts, all-collection empty/index preflight, and native document/count/byte/index equality before target HTTP. Retained sessions, profiles/history, stopped-scan durable identity and no duplicate attendance use the existing real HTTP flow. Output contains aggregate metadata only.

The existing baseline factory guard applies to both databases. Recovery adds conservative fixed 5 GiB allowances per database and full archive: 15 GiB available before source creation, 10 GiB before capture and 5 GiB before target creation. The archive stream rejects more than 5 GiB; source/target native storage summaries must each stay within 5 GiB. No external paths or storage knobs were added.

The small native 5-second execution/10-second socket bounds remain unchanged. Baseline native cursors/counts retain the 5-second execution bound, with a fixed 1,000,002-row limit and overflow refusal above 1,000,001 rows per collection. Native `_id_` count checks independently compare source rows to the captured count as well as target rows to the manifest. A single sorted cursor preserves BSON type ordering; type-bracketed `_id > last` keyset queries could skip later ID types. The actual independent full-volume run passed with this unchanged 5-second server execution bound; no longer archive/count execution limit was needed.

Only the baseline recovery native client's socket inactivity limit is 125 seconds, consistent with the existing full audit's 120-second server aggregation limit. Historical [full-fixture reference audits](ATOMIC-LECTURES.md) took about 35.94 seconds across two aggregations, so the small 10-second socket bound cannot reliably accommodate that existing work. This fixed compatibility bound also supported the actual independent full audit, which completed in 37,248.76 ms with zero invalid attendance and lectures. Performance-harness native defaults remain unchanged. API response and HTTP client budgets remain unchanged (8 and 10 seconds respectively); API driver settings remain unchanged.

## Builder verification

TDD: two selection/storage tests first failed because strict recovery selection and combined storage guards were absent; three existing BSON/ownership tests passed. After implementation, the focused suite passed 5/5. A native regression first failed because baseline recovery still used the small 10-second socket; after the fixed compatibility bound was applied, the native suite passed. Logs: `/tmp/sih-full-recovery-red.log`, `/tmp/sih-full-recovery-green.log`, `/tmp/sih-full-recovery-native-red.log` (outside Git).

Against frozen executable source:

- `node --test apps/api/tests/recovery.test.js`: 5/5 passed. Log `/tmp/sih-full-recovery-builder-unit.log`.
- `npm run recovery:test`: native 1/1 and real HTTP/CLI/SIGINT 4/4 passed. Log `/tmp/sih-full-recovery-builder-native-http-final.log`.
- Native integration uses a baseline-owned database with small data, preserving the full mode's socket configuration and archive scan selection. A separate mixed-ID collection crosses 1,000 rows with numeric, string and ObjectId keys; all 1,007 rows, content and indexes survive restore. This is not a full-volume substitute.
- CLI integration checks seven invalid/duplicate/input combinations, requires failure in `options`, and compares owned-cache directory inventories before/after each refusal. Small HTTP assertions require exact 22/6/30 source counts before HTTP and 22/6/31 afterward, retained profile/history and stopped-scan identity, finite timings, sanitized output and complete cleanup. Capture/restore SIGINT cleanup tests still pass.
- `node --check` for recovery runner/archive and `git diff --check` passed.

No actual full-baseline recovery was run by the builder. No dependency, lockfile, application runtime or policy changes were made.

## Independent verification of the final source

On 2026-11-30, an independent verifier ran the actual fixed baseline once, without competing MongoDB/build jobs and without changing executable source. The command `npm run --silent recovery:local -- --volume=baseline` exited zero. Pre-HTTP native counts were exactly **10,000 users, 100,000 lectures and 1,000,000 attendance rows**; the independent post-scan count was **1,000,001 attendance rows**. The seed covered 20 teachers, 1,000 live students, 8,980 archive students, 449 archive cohorts and 714 days of history. The full native role/reference/roster audit reported zero invalid lectures and attendance in 37,248.76 ms.

All **10 collections, 1,110,009 documents, 1,142,982,371 JSONL bytes and 28 indexes** matched before target HTTP. Source native counts, target native counts, canonical ordered document digests/bytes and complete supported index definitions all passed. All 11 listed BSON representations survived. Retained authenticated profile/history, original stopped attendance identity, no duplicate attendance and clean source drain passed. Every cleanup boolean was true; the final cache inventory was empty and the executable-aware owned-process check found no remaining PIDs. `releaseCapacityProven=false` remained explicit.

| Stage | Observed elapsed time |
| --- | ---: |
| Seed and audit | 107,640.53 ms |
| Source setup, HTTP and drain | 110,421.70 ms |
| Archive capture and preflight | 64,323.90 ms |
| Target setup | 1,290.35 ms |
| Restore plus verification | 187,774.01 ms |
| Restore preflight, within that total | 37,121.26 ms |
| Restore data and indexes, within that total | 86,740.92 ms |
| Native verification, within that total | 63,910.59 ms |
| Target HTTP smoke | 715.74 ms |
| Total before cleanup | 364,527.15 ms (about 6.1 minutes) |
| Cleanup | 600.72 ms |

These are local observations, not a production RTO/RPO result. The existing 5-second archive/count server execution bounds passed on this full fixture without adjustment. Baseline native socket inactivity remained bounded at 125 seconds for the unchanged 120-second full-audit aggregations; API response/HTTP client budgets and API driver settings remained unchanged.

Available disk before source creation was 331,122,597,888 bytes. Source allocated storage plus indexes before source HTTP was 450,527,232 bytes; the restored target allocated 441,503,744 bytes before target HTTP. The source storage sample precedes creation of HTTP/session/type-edge data, whereas native archive equality compares the complete drained source to the target; physical allocation is not expected to match between independent databases.

The independent monitor collected 358 process samples. Sampled peak aggregate process-tree RSS was 1,807,925,248 bytes; the largest sampled Node RSS was 223,121,408 bytes and MongoDB RSS 688,701,440 bytes. Minimum sampled system memory available was 3,778,695,168 bytes. It observed both owned MongoDB processes and both API lifecycle processes, TTL-disabled/cache arguments, and 2,531 archive permission samples with directories/files at 0700/0600. These sampled values are observations, not hard memory limits, continuous guarantees or release-capacity proof.

Independent `npm test` passed API **244/244** and web **14/14**. Contract drift, root typecheck and strict lint passed. Serial recovery integration passed native **1/1** and HTTP/CLI/SIGINT **4/4**. The unchanged default/miniature fixture checks passed, including 48 users, 424 lectures and 600 attendance rows in the miniature recipe. Independent code-quality and anti-pattern reviews found no actionable issues.

All 171 source/configuration file hashes stayed unchanged across independent verification; aggregate digest `c450f9f0e9136a847e24f9483106380e5c53d2634dbe077c639002631bf7c578`. Stdout redaction and stderr stage-only checks passed. The private evidence directory `/tmp/sih-full-recovery-independent/` holds `baseline.json`, `baseline.stderr.log`, `baseline-monitor.json`, `integrity.json` and `tests.log`, `contract.log`, `typecheck.log`, `lint.log`, `native-http-signal.log`, `fixtures.log`, all mode 0600 and outside Git. No raw archive, credentials, document rows or real student data were retained or committed.

## Remaining limits

Managed backups/PITR, access/encryption/retention controls, institution privacy approvals, agreed production recovery objectives, sustained capacity and final-topology rehearsal remain open. This single local full-volume synthetic recovery does not close full M4/Phase 10/12 acceptance or authorize deployment. Catchable signals clean owned resources; SIGKILL, power loss and filesystem/process failure remain outside JavaScript cleanup guarantees.
