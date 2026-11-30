# Bounded local recovery verification

Date: 2026-11-30. Scope: small, owned-only synthetic logical recovery; no deployment, real database/environment use, real student data or archive retention. This is a bounded implementation slice, not completion of the recovery, M4 or Phase 10 release gates. See the [runbook](../performance/LOCAL-RECOVERY.md).

TDD evidence: lightweight tests first failed with ordinary JSON losing BSON widths/Date values and with missing ownership refusal. Native integration first failed because snapshot behavior was absent. Real HTTP integration first failed because the recovery runner/report did not exist. Implementation then passed the focused checks. The native fixture also caught a test-owned extra empty target collection, correctly rejected by the restore preflight; the fixture was aligned without weakening the refusal.

Builder checks are recorded below as historical implementation evidence; final independent results follow.

- `node --test apps/api/tests/recovery.test.js`: 3/3 passed (canonical BSON edge values, index ordering/typed dates/unsupported options, forged ownership).
- `npm run recovery:test`: native round-trip passed; HTTP runner tests 4/4 passed (retained session/profile/history, stopped attendance identity/no duplicate, refused CLI target input, SIGINT cleanup during capture and restore). The final native suite additionally checks default TTL remains enabled, recovery TTL is disabled, same/forged/nonempty targets, extra collection refusal, index conflicts, truncated/corrupt files before inserts, unique constraints, unsupported collection options and private directory cleanup.
- `npm run --silent recovery:local > /tmp/sih-recovery-builder.json`: exit 0; all 10 collections verified before target HTTP, all smoke and cleanup booleans true. Native counts included users 22, lectures 6, attendances 31, auth sessions 2, QR sessions 1 and durable session evidence 1. There were 27 total indexes. The aggregate report contains no source rows, identifiers, credentials or URI.

The observed builder sample captured 45,890 JSONL bytes. Source setup and drain took approximately 1,762 ms, capture 51 ms, restore plus verification 96 ms and total before cleanup 2,776 ms. These local observations vary by run and are not production RTO/RPO evidence. Random fixture identities and synthetic password hashes make digest values vary between runs; equality is checked within each run.

## Independent verification of the final source

Independent checks on 2026-11-30 passed against the frozen implementation. Both independent implementation/standards and attendance-recovery reviews reported no actionable findings.

- `npm run recovery:test`: native archive suite 1/1 and real HTTP/signal suite 4/4 passed, including SIGINT during capture and restore. Supplemental native checks also passed for an archive-absent empty target collection, a forged archive handle, actual source/target TTL monitor re-enabling refusal, frozen ownership handles, private manifest/JSONL file modes 0600 and archive directory mode 0700, and unchanged cache directory inventory after cleanup.
- `npm test`: API 209/209 and web 13/13 passed. `npm run perf:test-fixtures` passed the unchanged default/miniature fixture behavior (48 users, 424 lectures, 600 attendance rows). Root typecheck, strict lint, contract drift and whitespace checks passed.
- `npm run --silent recovery:local`: the independent report verified 10 collections, 67 documents, 27 indexes and 45,890 JSONL bytes, with all 11 listed BSON representations preserved. The actual TTL monitor parameter was false on both owned databases. The source API exited cleanly and its parent connection disconnected before capture; native content/count/index equality was checked before target HTTP could mutate counters. Retained authenticated profiles/history, the original stopped attendance identity and no duplicate attendance all passed. Every cleanup boolean was true.
- A second scenario with hostile synthetic inherited configuration also passed, with private redacted output, unchanged cache inventory and no hostile paths created. No actual environment file, external database or real student data was used.

The final direct scenario measured source setup/drain 2,508.6 ms, capture 48.4 ms, restore/verification 173.9 ms and total before cleanup 4,475.3 ms. These are local observations, not production recovery objectives. Report `/tmp/sih-recovery-independent-20261130.json` and hostile-scenario report `/tmp/sih-recovery-independent-hostile-F6RXIp.json` remained outside Git, mode 0600. Independent logs use `/tmp/sih-recovery-independent-{native,scenario,tests,fixtures,typecheck,lint,contract,integrity}.log`; supplemental native evidence uses the `native-extra` log.

All 234 implementation/configuration file hashes matched before/after independent verification, aggregate digest `1ec95ea8e9480288cab81467362404dcadc73c19220844f144adc025cb1e0a47`. The final executable-aware process check found no owned MongoDB/API/recovery processes, retained archives or run directories. Raw reports, logs, temporary verifier scripts and database artifacts remain outside Git. A verifier-only substring process scan initially matched its own shell command; correcting it to inspect executable names and Node arguments passed without any application failure.

## Remaining limits

No full-volume recovery, managed-provider backup/PITR, institution privacy approval, production deployment or release capacity is claimed. `releaseCapacityProven=false` remains explicit. Recovery-only TTL and client bounds do not alter ordinary performance behavior. SIGINT checks compare owned-cache directory inventory before/after and require the report to confirm API exits and directory removal; uncatchable termination remains outside automatic cleanup guarantees.
