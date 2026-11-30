# Student lecture query diagnosis — 2026-11-30

This bounded performance slice diagnoses the real student lecture page/count queries on the owned 10,000-user / 100,000-lecture / 1,000,000-attendance synthetic fixture. It adds read-only opt-in harness diagnostics, a pure query builder shared with the controller and one explicit migration index already declared by the lecture schema. Phase 10 and release capacity remain open. No deployment, actual environment file, external database, real student data, dependency, quota, request/database deadline, QR validity or eligibility policy changed.

## Hypothesis and measured plans

Earlier independent full-volume runs reported student lecture p95 **717.50 ms**, then **473.03 ms** with unchanged product code. Those differing observations remain real; a later passing sample does not establish stable capacity. The previous native probes constrained status to completed and omitted the legacy OR branch, so they did not explain the endpoint.

The actual endpoint excludes deleted lectures and combines frozen roster membership with an unfrozen class/section fallback. It has no status constraint. Page and count run concurrently, then the hydrated bounded page receives attendance/QR DTO enrichment. The page sorts by descending date, start time and ID. The schema declares `{ class: 1, section: 1, date: 1 }`, but the explicit migration omitted it and startup disables automatic index creation. A missing fallback index was initially a hypothesis.

The first owned proof ran 2026-11-30 **11:54:06.413–11:56:10.683 UTC**, followed by successful cleanup/exit zero. Seeding/audit/distribution took 96,314.54 ms, including 35,426.02 ms for full native reference audits with zero invalid rows or lectures. It used Node v22.23.5, MongoDB 8.2.6, Mongoose 8.24.11, the existing 384/256 MiB parent/API heap limits, 0.25 GiB Mongo cache, two API processes and the same fixed full fixture. No other tests/build/performance jobs ran concurrently.

Only after capturing endpoint and legacy-branch `COLLSCAN` on the owned database did a temporary comparison block create the fixed schema-declared index, then repeat the probes and actual HTTP requests against the **same fixture**. The block is removed from the committed runner; the final flag is read-only. The separate mode-0600 comparison runner remains outside Git for independent reproduction against a freshly owned database, including emulation of the old index inventory. Raw reports, logs and synthetic data remain outside Git.

| Exact default query measurement | Before candidate | After candidate |
| --- | ---: | ---: |
| Endpoint page documents / keys examined | 100,000 / 0 | 2,006 / 2,005 |
| Endpoint count documents / keys examined | 100,000 / 0 | 2,005 / 2,005 |
| Endpoint page / count explain execution time | 377 / 283 ms | 3 / 3 ms |
| Native sequential page / count wall time | 401.05 / 272.71 ms | 33.84 / 6.06 ms |
| Frozen branch page documents examined | 1,002 | 1,002 |
| Legacy branch page documents examined | 100,000 | 1,003 |
| Real default endpoint HTTP p50 / p95, six samples | 395.67 / 423.12 ms | 29.00 / 38.50 ms |
| Real current-day endpoint HTTP p50 / p95, six samples | 363.11 / 394.11 ms | 11.94 / 12.25 ms |

The baseline default/date endpoint page and count both used `COLLSCAN`; page also had `SORT`. The frozen branch used `roster_student_completed_date`; the legacy branch scanned all 100,000 lectures even though it returned only the one scheduled lecture. After the candidate, default page/count used `OR` + `IXSCAN` with `class_1_section_1_date_1` and `roster_student_completed_date`. Page retained an in-memory `SORT`. All page/count/branch explains reported no disk sort and zero spill counters. The date-scoped endpoint examined two page documents / one count document (three keys for each); its legacy branch examined one document/key. No sort-specific index is justified by this evidence.

Before/after default results remained ten rows from 1,003 eligible lectures; the date-scoped page/count remained one. Full ordered DTO digests, covering IDs and attendance/QR counts, were identical within each six-request set and across the candidate: default `5cabcfe13f23015b36083409612a712f0106f0963b784dafcb522db5fab785be`; date `16c4a093b2e190f823b274f07b0817444cc0f5a1a0c3e176aca681ccd5c7072a`. These are hashes only, with no row content. Baseline/candidate report SHA-256: `8e8f7065b19d6693e6e960df0c1c7c5f8a43642bc9ebc3cabb26442028a446f7`.

The following timed classroom burst in that same experimental run accepted all 1,000 scans (p95 26.51 ms), student lectures p95 52.64 ms, student attendance 194.07 ms, profile 13.79 ms and teacher display 32.49 ms. All six local gates were true. This is an implementation experiment after additional cache-warming probes and candidate index construction, not final-source verification or sustained capacity proof.

## Conditional change and verification

Measured scan reduction and matching DTOs justify adding only `{ class: 1, section: 1, date: 1 }` to `migrate-indexes.js`. It retains the existing schema default name `class_1_section_1_date_1`, supports an existing default-named index and remains idempotent. The migration remains dry-run by default and audits before applying. Deployment requires the existing write-paused migration procedure; no running or external database was migrated by this task. Rollback of the source change removes that migration call and the diagnostics/helper; dropping a deployed index would be a separate reviewed operational action.

Characterization passed the four existing student route tests before extraction, then again after: IST date boundaries and total-before-pagination, owner/frozen/legacy eligibility, missing cohorts, deletion exclusion, bounded validation, stable tie ordering and roster privacy. The new diagnostics option first failed with `Invalid harness option`; it now accepts only the fixed opt-in and rejects arbitrary/duplicate values. Plan sanitization failed before the module existed, and a further red regression exposed traversal into a synthetic document containing misleading stage/index fields. Traversal now follows plan edges only. A real migration test failed because zero cohort indexes existed; it now verifies dry-run, exact default index key/name, idempotence and compatibility with an already-created schema index.

Final independent verification of the bounded source is recorded below. The opt-in command and interpretation are in the [runbook](../performance/LOCAL-HARNESS.md).

## Independent verification of the bounded source

The independent run on 2026-11-30 **12:01:37.757–12:03:42.578 UTC** seeded one fresh owned database, reproduced the old index inventory, compared the candidate on that same fixture, then ran the actual classroom burst. Seed/audit/distribution took **99,073.31 ms**, including **35,011.28 ms** for full reference audits with zero invalid attendance rows or lectures. Counts were exactly 10,000 users / 100,000 lectures / 1,000,000 attendance before load. Runtime versions and heap/cache limits matched the implementation experiment above. Tests, typecheck, lint, contract checks and this full run executed serially.

| Exact independent query measurement | Before candidate | After candidate |
| --- | ---: | ---: |
| Default endpoint page documents / keys examined | 100,000 / 0 | 2,006 / 2,005 |
| Default endpoint count documents / keys examined | 100,000 / 0 | 2,005 / 2,005 |
| Default page / count explain execution time | 386 / 255 ms | 3 / 3 ms |
| Default native sequential page / count wall time | 394.12 / 254.08 ms | 33.73 / 4.69 ms |
| Frozen branch page documents examined | 1,002 | 1,002 |
| Legacy branch page documents examined | 100,000 | 1,003 |
| Real default HTTP p50 / p95, six samples | 354.15 / 400.56 ms | 20.23 / 29.78 ms |
| Real current-day HTTP p50 / p95, six samples | 351.89 / 365.12 ms | 8.32 / 9.09 ms |

Both baseline endpoint scopes used page/count `COLLSCAN`. Candidate default/date plans used `OR` and `IXSCAN`, with page `SORT`; all scopes and branches had no disk sort and zero spills. Candidate date page/count examined two/one documents and three/three keys, with 0/0 ms explain execution and 0.84/0.72 ms native wall time. The frozen branch remained indexed throughout. Default native and HTTP totals stayed 1,003 with ten returned rows; date totals stayed one with one returned row. All six HTTP responses per scope matched within and across index states, including full DTO content and ordered IDs. Default ordered DTO SHA-256: `6c9ef9b8c0a8a2f5addde775f841ea649f02fc10d4b6e76330d2e0f8386dc25a`; date: `2471a448224cccfde84e20cf1e00afd47a84240165ac755b1bd0697454c3b764`. Hashes can differ between fresh runs because fixtures use fresh identifiers; equality is required within each comparison.

| Subsequent actual classroom burst | Independent result |
| --- | ---: |
| Accepted / offered scans; accepted p95 | 1,000 / 1,000; 12.99 ms |
| Profile accepted / offered; p95 | 17 / 17; 8.18 ms |
| Student attendance accepted / offered; p95 | 17 / 17; 123.31 ms |
| Student lectures accepted / offered; p95 | 16 / 16; 28.91 ms |
| Teacher display accepted / offered; p95 | 40 / 40; 29.61 ms |

All four read-route gates, all six top-level local gates and `localBudgetsPass` were true; `releaseCapacityProven=false`. There were no scheduler drops, route errors, missing or duplicate accepted records, identity mismatches, failed-or-uncertain committed writes or unattempted committed writes. CSRF/login, cross-process sessions/revocation, replay/Stop identity and survivor-read smokes passed; single-API SIGTERM exit took 28.81 ms, without sustained in-flight drain proof. Parent peak RSS was 423,346,176 bytes; API maximum observed RSS was 167,235,584 / 164,786,176 bytes; Mongo sampled resident memory was 566 MiB and cache usage 211,964,020 / 268,435,456 bytes. These are observations, not provider reservations or sizing claims.

Independent root `npm test` passed API **206/206** and web **13/13**; root `npm run typecheck`, `npm run lint` (zero warnings), `npm run contract:check` and `git diff --check` passed. Migration coverage passed dry-run, exact key/default name, idempotence and reuse of an existing default-named schema index. A manifest confirmed all **227 source/configuration files unchanged** through verification. Owned run directories, both API processes and owned Mongo processes were gone after cleanup. The report and logs were mode 0600; plans were sanitized to known plan edges, and output checks excluded credentials, raw ObjectIDs, row content and connection strings. The logs retain the existing Node typeless-module warning from web tests; this did not fail those tests.

### Reproduction and provenance limits

The committed command below creates the candidate index through the explicit migration on its **owned empty database before seeding**, then performs read-only diagnostics. It cannot reproduce the missing-index baseline by itself:

```sh
npm run --silent perf:local -- --scenario=classroom --volume=baseline --diagnostics=student-lectures --output=/tmp/smart-ams-student-queries-fresh.json
```

The independent comparison used `/tmp/sih-student-query-compare-v2-20261130.mjs`, an external copy of the current runner with absolute local imports and a fixed comparison block only: after seeding, drop only `class_1_section_1_date_1` on the owned database, run baseline diagnostics, recreate exactly `{ class: 1, section: 1, date: 1 }`, repeat diagnostics and assert DTO digest equality before the existing burst. It reused the current committed-source diagnostic modules; no repository source changed. Its SHA-256 was `7e230a051224bb01a3cc03857c01270c9c77e21796be33495dcdad85d2014761`. Where that exact local script is retained, the invocation is:

```sh
node --max-old-space-size=384 /tmp/sih-student-query-compare-v2-20261130.mjs --scenario=classroom --volume=baseline --diagnostics=student-lectures --output=/tmp/sih-student-query-comparison-fresh.json
```

The external comparator is machine-specific, outside Git and not a supported arbitrary-database migration tool; the comparison recipe above records its scope, not a claim that the uncommitted script is available from a checkout. Never drop indexes on an external database to reproduce this experiment. Aggregate report `/tmp/sih-student-query-independent-20261130-verifier.json` SHA-256: `4927f23655d8e98a4f1c300ba88902b8a9a61caa46fabd07c69712d5d86b8c05`. Verification logs use `/tmp/sih-query-independent-{comparator,tests,typecheck,lint,contract,integrity}.log`. Raw scripts/reports/logs, fixture rows and database/cache artifacts remain outside Git.

These independent results supersede the implementation experiment for this bounded source. They support the missing-index diagnosis and response equivalence; cache warming and the short sample prevent a stable-capacity claim. The earlier 717.50/473.03 ms observations remain historical evidence. No real or external database was migrated: deployment still requires the existing audited, write-paused manual migration procedure.

## Limits

The probes execute before QR starts and outside the timed bursts. Caches are warm after fixture seed/audits and sequential probes; candidate index construction further changes cache state. Native sequential wall clocks exclude Mongoose hydration, auth and DTO enrichment, while the real endpoint runs page/count concurrently and includes those costs. These values cannot be subtracted to derive DTO time. Six-request p95 is the maximum sample. The strong evidence here is the repeatable change from full collection scans to bounded indexed OR plans with identical results; stable latency still needs independent and sustained testing.

No projection/hydration optimization was attempted. The remaining Phase 10 gates include the 60-minute active-user hold, 15-minute 200-RPS mix, class/boundary/slow-client and auth pressure matrices, complete pool/CPU/IO metrics, managed/final-topology recovery and sizing/cost/headroom. `releaseCapacityProven=false` throughout.

Subsequent preparation: [small owned synthetic logical recovery](LOCAL-RECOVERY.md) independently verifies private typed archive/restore and retained sessions/history/Stop identity. Full-volume/provider recovery, agreed RPO/RTO and full M4/Phase 10 acceptance remain open.
