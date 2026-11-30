# Atomic lecture identity — bounded correctness slice

Implemented locally on 2026-11-30. This slice closes the create/update duplicate race after the explicit migration is applied. It does not complete the broader roadmap, deploy anything, or approve use of institutional data.

## Identity and database enforcement

The identity remains `(teacherId, lectureNumber, class, section, India calendar day)`. Text is trimmed and case sensitive; name, subject and start/end times are not identity fields. Deleted lectures continue reserving their identities. Existing timestamped dates are interpreted using the existing lookup's fixed UTC+05:30 offset, including historical dates; changing to Olson historical timezone offsets would change existing behavior. Supported day years remain `0000` through `9999`.

`identityDay` is derived from the stored `date` as `YYYY-MM-DD`. Mongoose creation/validation derives it internally, and the allowlisted update handler derives it after request validation. Updates compare the loaded date, lecture number, class and section as well as the existing time guards before writing, so concurrent partial edits cannot persist a stale derived day. Same-record contention returns the existing 409 reload response. The internal field is excluded from JSON lecture responses and attendance-enriched DTOs; `toObject()` retains it for native synthetic fixture inserts.

The friendly precheck and update compare-and-set explicitly use simple collation, preserving case-sensitive identity comparisons even when a legacy collection has a case-insensitive default. The stable `lecture_identity_unique` index is a full, non-sparse, nonpartial unique compound index in the listed order, with simple collation. It covers every migrated row, including deleted rows. Only E11000 with both this known index name and its exact key field pattern becomes the existing safe 400 duplicate message. Unrelated duplicate/storage errors retain safe 500 responses. The friendly create precheck remains for legacy sequential behavior, but is not the atomicity mechanism. No lock, claim collection, automatic retry/replay, per-request index creation or startup index migration was added; `autoIndex: false` remains configured.

MongoDB documents [UTC-offset formatting with `$dateToString`](https://www.mongodb.com/docs/manual/reference/operator/aggregation/datetostring/) and [compound unique enforcement and refusal of existing duplicates](https://www.mongodb.com/docs/manual/core/index-unique/). The native backfill uses `%Y-%m-%d` and `+05:30`, guarded by BSON date type and the supported year range.

## Required manual migration before deployment

The atomic guarantee requires an audited, write-paused migration of the actual database **before deployment/resuming lecture writers**. No real database connection or migration was performed for this slice.

1. Keep all application instances, background jobs and external lecture writers paused for the complete audit, backfill and index-build window. Follow the established reviewed backup/rollback procedure; the local owned-database recovery harness is synthetic evidence only.
2. From `apps/api`, select the intended database through the existing operator configuration. Run `npm run audit:data` using a read-only identity and `npm run migrate:indexes` for a read-only preview. Neither preview loads models nor writes rows/indexes. Output contains aggregate counts and capability/index booleans, without IDs or document contents.
3. Resolve duplicate identities, invalid/missing identity components or dates, malformed/stale canonical days and identity-index conflicts through institutional review. The script never merges/deletes duplicates or invents a historical date. Existing other integrity/topology blockers still apply. Missing `identityDay` alone is a backfill prerequisite and does not block migration; present-counter drift retains its existing treatment.
4. With writers still paused, use `npm run migrate:indexes -- --apply`. Before any mutation, the audit rejects invalid/duplicate lecture identities and incompatible identity index definitions (including reordered or descending keys, wrong names/options/collation, sparse or partial coverage). This is a preflight for the new lecture identity index, not a new all-index conflict preflight for every older migration index.
5. Apply fills only absent `identityDay` fields from each actual stored `date`, in `_id`-ordered batches of at most 200 rows by default (the exported function accepts bounded test/operator batch sizes of 1–1000). Reruns skip completed rows; an interrupted backfill can resume. Existing malformed/stale values are not overwritten. The script then creates the full unique index and the existing reviewed index set. Matching identity indexes are reused idempotently; incompatible ones are not dropped automatically.
6. Run the audit again while paused. Require zero integrity findings, `indexes.lectureIdentityUnique=true`, the existing attendance index prerequisite and transaction-capable topology. A missing day/index causes audit CLI exit 2. Resume only compatible application/native writers that preserve the canonical field; the index alone cannot infer a day for arbitrary raw writes.

The audit and migration are not one snapshot or transaction. Backfill/index changes are resumable, not an atomic migration of all collections. Older writers must remain stopped; a rollback must preserve this invariant and internal field rather than restore unconstrained lecture writes.

## Observed red/green evidence

Disposable MongoDB 8.2.6 replica sets and synthetic HTTP/browser-client fixtures only:

- RED: a deterministic barrier held eight real create prechecks until all had read no match. Baseline returned **eight 201 responses**, rather than one; `/tmp/sih-atomic-red.log` records the assertion `8 !== 1`. No arbitrary race sleep was used.
- GREEN: the same barrier produced exactly one 201, seven safe 400 responses and one stored row after installing the unique index in test setup. Distinct identities and teachers can still create concurrently.
- Race coverage includes create versus identity-changing update, two records updating to one identity, and same-record concurrent date/class changes. It checks durable uniqueness and synchronized day fields, alongside fixed India day edges, non-midnight legacy timestamps, deleted reservation, protected fields and unrelated error handling.
- Audit tests cover aggregate-only output, monitored zero mutation commands during audit/dry-run, same-day legacy timestamp duplicates, invalid fields/dates/day values, conflicting/reordered index definitions, bounded missing-day backfill, full native duplicate enforcement and repeated apply.
- A collection with a real native case-insensitive default reproduced two further RED failures: a case-distinct create returned 400 instead of 201, and a stale case-only compare-and-set returned 200 instead of 409. Explicit simple collation made both GREEN. A differently named descending case-insensitive identity index now blocks apply before backfill (`/tmp/sih-atomic-collation-red.log` and `/tmp/sih-atomic-cas-collation-red.log`).
- Additional observed RED cases caught null date coercion and a same-name index with reordered compound fields before the corresponding guards were added (`/tmp/sih-atomic-boundary-red.log`).

Validation run for this implementation:

```text
node --test apps/api/tests/lecture-identity.test.js apps/api/tests/audit.test.js apps/api/tests/validation.test.js apps/api/tests/student-lectures.test.js apps/api/tests/teacher-lectures.test.js
49 tests passed; 0 failed
npm run perf:test-fixtures
Owned/default/miniature-volume/count/space/full-reference/unique checks passed
npm run recovery:test
native archive/restore test passed; 4 CLI/smoke/interruption tests passed
npm run typecheck
passed
npm run lint
passed
npm run contract:check
passed
```

The native miniature contains 424 lectures and 600 attendance rows. It independently audits all fixture identities and rejects a native duplicate with the index enabled. Bulk history rows explicitly derive the canonical day; the volume recipe uses distinct lecture numbers. General API helper fixtures now generate distinct lecture numbers unless a test explicitly overrides identity, so report fixtures no longer manufacture accidental duplicate identities.

Native recovery verifies that the manifest preserves the full unique identity index, restored canonical fields match the source, and a restored native duplicate insert fails. Historical performance/recovery measurements remain historical; this slice adds a stored field/index and does not re-label old byte counts, index inventories or full-volume timings as new evidence. The new independent full-volume sample is recorded separately below. Managed/final topology, sustained load, broader security gates, actual data approval and deployment remain open. Auth, lecture, QR and report OpenAPI/endpoint contract work remains; no additional transport contract implementation was added here.

## Final independent verification

An independent verifier reran the final implementation on 2026-11-30 without changing source. Standards and specification reviews were resolved and clear before this bounded slice was committed. These are local synthetic results, not an institutional migration or release acceptance.

| Check | Recorded result |
| --- | --- |
| Root `npm test` | API 227/227 and web 14/14; zero failures |
| Root `npm run perf:test-fixtures` | Owned/default/miniature volume, counts, space, complete reference/identity audit and native unique rejection passed; miniature 424 lectures/600 attendance |
| Root `npm run recovery:test` | Native archive/restore 1/1; HTTP/smoke/interruption 4/4. Restored canonical days and the full unique identity index match; restored native duplicate rejected |
| Root `npm run typecheck`, `npm run lint`, `npm run contract:check` | All exited zero; strict zero-warning web lint and existing planner contract drift check passed |
| Production Chromium suite | 80/80 in 50.6 s using the validated existing configured-origin production artifact; web source was unchanged from baseline `2124731`. This run did not rebuild the artifact |
| Source integrity | All 239 source/configuration file hashes unchanged during verification; before/after digest `b6d9643f56d73a72e7ce704b3ec87501ef673c3623bf494715784612113747a2` |
| Cleanup and artifact safety | No owned matching processes, run cache/archive directories or listening sockets remained. Aggregate report and logs were mode 0600; report sanitation scan clean |

Local uncommitted logs: `/tmp/sih-atomic-final-tests.log`, `/tmp/sih-atomic-final-fixtures.log`, `/tmp/sih-atomic-final-recovery.log`, `/tmp/sih-atomic-final-typecheck.log`, `/tmp/sih-atomic-final-lint.log`, `/tmp/sih-atomic-final-contract.log`, `/tmp/sih-atomic-final-fullscenario.log`, `/tmp/sih-atomic-final-browser.log` and `/tmp/sih-atomic-final-integrity.log`. They are ephemeral operator evidence, not repository artifacts. An initial non-reuse bind probe failed on browser HTTP `TIME_WAIT` sockets; `ss` showed zero listeners and `SO_REUSEADDR` binds succeeded on both ports. The corrected cleanup check records this tooling false positive rather than an application failure.

### Actual full-volume sample with the new index

The owned `classroom` / `baseline` run used two API processes, a single-member MongoDB 8.2.6 replica set with 0.25 GiB cache, Node v22.23.5 and Mongoose 8.24.11. The pre-load native counts were exactly **10,000 users, 100,000 lectures and 1,000,000 attendance rows**. The full `lecture_identity_unique` index was active; fixture rows derived the fixed-offset canonical day. Seeding took 104.97 s; the complete reference audit took 35.94 s and reported zero invalid lectures/attendance. This is an actual full dataset run, separate from the miniature fixture check.

| Timed/reconciled measure | Result |
| --- | --- |
| 20×50 scans offered/dispatched/accepted/durable | 1,000 / 1,000 / 1,000 / 1,000 |
| Accepted scan latency | p50 12.21 ms; p95 18.99 ms; p99 27.42 ms |
| Authenticated reads and teacher display polls | 50/50 and 40/40 accepted |
| Read p95 | Profile 9.84 ms; student attendance 144.99 ms; student lectures 31.83 ms; teacher display 28.78 ms |
| Errors/drops/reconciliation | Zero 429/503/timeouts/other errors or dropped arrivals; zero lost accepted rows, duplicate groups, response-identity mismatches or failed/uncertain committed rows |
| Pre-load storage | Data 855,045,189 bytes; allocated storage 132,403,200 bytes; indexes 319,565,824 bytes; allocated total 451,969,024 bytes |
| Local gates / release claim | All local gates true; `releaseCapacityProven=false` |

The sanitized aggregate report is local-only `/tmp/sih-atomic-full-53a3e879fcc644d9a3a50275885c6f75.json` (0600). The sample does not establish the 60-minute 1,000-active-user hold, 15-minute 200 RPS mix, 50/100/200-student matrix, slow-mobile/slot-boundary behavior, provider backup/PITR, managed failover or final-topology capacity. Full M1/M2/M4 and Phase 10/12 acceptance remain open. No deployment, real-data access, real-database migration or infrastructure purchase occurred. The write-paused manual migration above remains a prerequisite before rollout or resuming lecture writers on the actual database.
