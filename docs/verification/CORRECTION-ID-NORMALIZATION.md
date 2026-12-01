# Correction target ObjectId value comparison

Date: 2026-12-01. Bounded follow-up to [correction/audit transport contracts](CORRECTION-CONTRACTS.md), whose historical verification applies to contract commit `2cbd0da`. Synthetic fixtures and owned MongoDB 8.2.6 memory replica sets only; no real student data, migration or deployment.

## Defect and change

The attendance router accepts case-insensitive 24-hex resource IDs. The correction controller previously compared each frozen student's lowercase ObjectId string with the raw student path string, so an uppercase spelling of the same eligible ObjectId returned 403. The one-line runtime fix uses the existing ObjectId `equals` method. It compares identity at the frozen-roster boundary without rewriting request parameters or bodies.

The regression freezes the deterministic synthetic historical student ID `abcdefabcdefabcdefabcdef`, which necessarily contains letters. An uppercase first manual PUT succeeds at revision 1; lowercase and mixed-case updates retain the same attendance ID and reach revisions 2 and 3. Exactly one attendance row and three audits remain, with before revisions null/1/2 and after revisions 1/2/3. A stale reviewed revision returns 409; a foreign owner and uppercase out-of-roster identity return 403; malformed ID syntax returns 400. These denied requests add no attendance row, audit or lecture revision. Existing real concurrency, deletion-race, QR-evidence and feature-policy regressions remain intact.

The follow-up also completes the prior review's optional fault-fixture teardown hardening. The command listener is removed first. Nested finally blocks attempt only the tracked transaction session's kill, independent control-client close, owned Mongoose disconnect and reconnect even if an earlier cleanup operation rejects. The existing outer finally still runs after failpoint-disable failure. Cleanup attempts are guaranteed by the nested finally blocks, but a later cleanup rejection can replace an earlier assertion or cleanup error under JavaScript finally semantics; this fixture does not aggregate errors or guarantee preservation of the primary failure. Real busy/uncertain response assertions and scoped failpoint cleanup remain unchanged.

OpenAPI now describes ObjectId value comparison for `correctAttendance` and its student path parameter. Regenerated `api.d.ts` changes comments only: no DTO, schema, status or response shape changes. Authentication, owner/cohort checks, frozen-roster policy, reviewed revisions, atomic audit behavior and feature gating retain their existing rules. No dependency, lockfile, model, index, migration, infrastructure or frontend runtime changes are included.

## Builder verification

Before the controller fix, the new real HTTP test failed at its first uppercase PUT with **actual 403, expected 200**: **0/1 passed**, no skips, in **3.561 seconds**. After the single-line fix and cleanup hardening, the serial focused command passed **30/30**, no failures/skips, in **14.911 seconds**: 13 correction/audit contract checks, 3 metadata checks and 14 override checks including the new regression.

```sh
node --test --test-concurrency=1 --test-name-pattern='ObjectId letter case' apps/api/tests/overrides.test.js
node --test --test-concurrency=1 apps/api/tests/correction-contract.test.js apps/api/tests/correction-contract-metadata.test.js apps/api/tests/overrides.test.js
npm run contract:generate
```

Generation passed and the generated declaration diff contains comments only. Private mode-0600 evidence is `/tmp/sih-correction-id-red.log`, `/tmp/sih-correction-id-focused.log` and `/tmp/sih-correction-id-generate.log`; these ephemeral local logs are not committed.

## Independent verification and remaining work

Executable source, OpenAPI and generated declarations were frozen after focused GREEN and generation. Independent root `npm test` passed **311/311 API tests across 24 suites** in **56.4915 seconds**, and **14/14 web unit tests** in **1.2629 seconds**; total command duration was **58.350 seconds**, with zero failures, skips or cancellations. The new case-identity HTTP regression also passed in the full API run (**166.27 ms**).

Independent review found no runtime or security issues. The cleanup diagnostic limitation described above is accepted: guaranteed cleanup attempts do not imply error aggregation or preservation of the original failure.

Independent semantic comparison found exactly two changed OpenAPI description values: `correctAttendance.description` and its `studentId` path-parameter description. Schemas, methods, security, requests and responses are unchanged; all other 24 operations are unchanged. Generated declarations are equivalent after removing comments and whitespace, with normalized SHA-256 `ad699e1c32f2e25d345e30392a988fa3b4cfff200a1e3ac43120cdd6f51e9821`.

Fresh independent contract/schema drift checking (**1.618 seconds**), root API/web typecheck (**4.053 seconds**), zero-warning strict lint (**2.279 seconds**) and `git diff --check` passed. Final integrity comparison confirmed all **190 tracked non-Markdown files** unchanged from the frozen source.

All **96 observed owned processes** exited and all **24 captured owned MongoDB database paths** were removed; no owned process or database path remains. The **11 pre-existing MongoDB directories** and unrelated listeners on ports 5173/8000/55432 were retained. Ports 3100/3101 are free. Cleanup selected only resources owned by the verification run.

Private independent evidence is under `/tmp/sih-correction-id-independent-20261201` (directory mode 0700; evidence files mode 0600): `root-test.log`, `contract-equivalence.json`, `contract-check.log`, `typecheck.log`, `lint.log` and `cleanup-and-integrity.json`. The final `summary.json` SHA-256 is `553fa4db5ae7ef29d3fbdcad9020ca77423a00849d813f321147b4047b9f0e51`; `SHA256SUMS.json` records evidence checksums and has SHA-256 `fc1d1490bcb5b1e6245a9c63e238168691fa7ce001ee357a2dbd64f27598a5b2`. These ephemeral local artifacts are not committed. Local independent verification is complete for this bounded fix; no hosted CI or fresh dependency-audit result is claimed.

The prior contract slice's **84/84 production Chromium checks** remain historical evidence for its unchanged frontend. This backend value-comparison fix does not require a new frontend build/browser run when its targeted real HTTP checks and independent full API regression pass. No fresh browser result is claimed for this follow-up.

Full Phase 8, scanner/marking contracts, broader backend conversion/service extraction, capacity/managed recovery, manual accessibility/camera review, privacy/data approvals and institutional/deployment acceptance remain open. This bounded repair does not close those milestones or authorize rollout.
