# Typed public attendance mark projection

Date: 2026-12-01. Bounded ADR-003/Phase 8 follow-up from `d80e94a`. This supersedes the raw mark response limitation recorded in [mark transport verification](MARK-CONTRACTS.md). Full Phase 8 remains partial. Synthetic fixtures and owned disposable MongoDB only; no deployment, migration or real student data.

`POST /api/attendance/mark` now returns an explicit allowlist through the common fresh/replay/duplicate-key response path. The small native TypeScript serializer returns the generated `AttendanceMarkRecord`; its private input derives public keys from that type with ObjectId/Date adapters. API strict checking includes this boundary and a compile fixture; the surrounding controller remains JavaScript. Native Node type stripping uses the existing supported runtime and adds no compiler, loader or dependency.

The wire excludes exactly ten prior fields: `ipAddress`, `userAgent`, `qrProtocol`, `qrSessionId`, `qrKeyId`, `qrSlot`, `writePreparedAt`, `validationDelayMs`, `lastCorrectedBy` and `__v`. Stored metadata remains available to existing audit/boundary logic. All other documented mark fields remain: `_id`, student ID/name/employee ID, lecture ID/name, class/section, teacher ID/name, status, `markedAt`, `acceptedAt`, source, revision, `lastCorrectedAt`, `markedBy`, `createdAt` and `updatedAt`. IDs become strings; dates preserve JSON ISO/null semantics, including omitted/null historical values and hydration defaults. Corrected absent status remains recoverable after Stop/session cleanup. The serializer never invokes the source document's `toJSON` or copies unknown native fields.

The canonical source, generated API/web declarations, compile fixtures and active descriptions follow this intentional wire narrowing. Parsed comparison preserves all 26 other operations and all other contract values, except the overall description, mark description and the single mark schema's ten removed properties/description. Coverage remains 27 operations over 24 paths. The 105 other component schemas retain their parsed values. Scanner consumers use success/message; performance/recovery harnesses use retained `_id`. No UI or harness changes are needed.

Insertion, private persistence, validation/eligibility, natural-key recovery, Stop/expiry policy, correction/audit, sessions, quota and retired retrieval behavior are unchanged.

## Builder verification

Using test-driven development and the minimal existing Node/TypeScript pattern:

- Initial valid RED: 13 focused tests, 6 passed and 7 failed. Six actual HTTP checks failed specifically because `ipAddress` was still exposed; the metadata check accepted a forbidden property. Immediate GREEN passed 13/13.
- A native Date regression subsequently failed 1/1 with `Invalid time value` under `toISOString`; `Date.toJSON` then preserved the prior JSON null behavior. This test also verifies the source object's `toJSON` is never invoked.
- Final focused checks passed **40/40** in **26.899 seconds**, with no failures/cancellations/skips. Coverage includes signed fresh inserts, actual teacher correction to absent, invalid-signature replay after Stop and session cleanup, legacy/manual/historical rows, public null/omission/defaults and real concurrent duplicate-key winners. Four gated real initial reads ensure four misses and three actual winner reads. The test releases its gate on abort and in `finally`, drains outstanding requests and removes the abort listener. A synthetic unexpected field is inserted natively, verified to survive hydration/document JSON, and excluded from HTTP output; the stored corrected document is unchanged by replay. Signed acceptance private evidence remains in storage.
- Generation (0.806 s), schema/declaration drift (1.688 s), root API/web typecheck (2.539 s), parsed preservation (0.305 s) and `git diff --check` passed.

```sh
node --test --test-concurrency=1 apps/api/tests/attendance-mark.test.js apps/api/tests/mark-contract.test.js apps/api/tests/mark-contract-metadata.test.js apps/api/tests/attendance.test.js apps/api/tests/qr-lifecycle.test.js
npm run contract:generate
npm run contract:check
npm run typecheck
node /tmp/sih-mark-projection-builder-20261201/preserved.cjs
git diff --check
```

Private ephemeral evidence is in mode-0700 `/tmp/sih-mark-projection-builder-20261201` with mode-0600 files: `red.log`, `green.log`, `date-red.log`, and `focused`, `generate`, `check`, `types`, `preserved` command logs/records. `source-freeze.json` records non-prose source hashes for handoff. These synthetic-only local files are not committed. Fixtures close their own HTTP server, connection and replica set; no broad process or directory cleanup was performed.

## Independent verification

An independent verifier ran these checks strictly serially against the frozen working tree based on `d80e94a`. Every command exited 0; no source, schema, test or dependency changes were made during verification. Both independent quality and anti-pattern reviews are clear after the recorded test-gate teardown fixes.

| Command | Fresh result | Wall time |
| --- | --- | --- |
| `npm test` | API **325/325**, web **14/14**; zero failures, cancellations or skips | 66.724 s |
| `npm run contract:check` | Schema validation and generated declaration drift passed | 3.482 s |
| `npm run typecheck` | Typed API policy/serializer boundaries, their fixtures and web passed | 5.626 s |
| `npm run lint` | Zero-warning ESLint passed | 5.067 s |
| `API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu npm run build` | Fresh production build passed | 24.865 s |
| `API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu PLAYWRIGHT_SERVER_MODE=production npm run test:browser` | **84/84** production Chromium checks; no failures or retries | 70.165 s |
| `npm audit --prefix apps/api --json` | **0 vulnerabilities** | 1.666 s |
| `npm audit --prefix apps/web --json` | **0 vulnerabilities** | 1.703 s |
| `node /tmp/sih-mark-projection-independent-20261201/preservation.cjs` | Parsed contract preservation passed | 0.873 s |

API and web test-runner durations were 63.662 s and 1.524 s respectively. Existing web-unit module-type notices were informational; strict lint emitted no warnings. Browser checks used synthetic intercepted fixtures plus the existing actual Next → Express → disposable MongoDB cookie lifecycle fixture. No application database or real student data was used. New performance/recovery runs were unnecessary: the harnesses consume retained `_id`, and acceptance/creation timestamps and storage policy are unchanged.

The runtime TypeScript addition also received an isolated production-only smoke on Node **v22.23.5** (npm **12.2.3**). An owned mode-0700 temporary snapshot contained only API source, its package/lock files, the generated type declaration and the synthetic smoke. `npm ci --omit=dev --ignore-scripts` passed in **2.225 s**; plain `node native-smoke.mjs` passed in **0.857 s** without a TypeScript package/compiler, loader or type-stripping flag. It imported the serializer, controller and app, created the production app with a synthetic HTTPS origin and never connected to MongoDB. Synthetic ObjectIds became strings, corrected `absent` status/revision remained public, dates preserved ISO/null/omission semantics, and all ten private fields plus an unknown field stayed excluded. Only that exact owned temporary installation was removed afterward.

The parsed comparison against `d80e94a` confirms **27 operations over 24 paths**, all **26 other operations** and **105 other component schemas** unchanged. The only allowed differences are `info.description`, the mark operation description, the `AttendanceMarkRecord` description and its ten removed properties listed above; its **19** public properties remain. The detailed before/after values are retained privately.

All **196 tracked or untracked non-Markdown source/configuration files** matched the builder freeze and remained SHA-256 identical after verification, including YAML, generated declarations and tests. The canonical sorted manifest SHA-256 is `c35e81603d6398a33bf29acb6ccb71a88262485272e0f34c808ab0dd6c76c344`.

Private ephemeral evidence is in mode-0700 `/tmp/sih-mark-projection-independent-20261201`, with mode-0600 files. The `test`, `contract`, `types`, `lint`, `build`, `browser`, `audit-api`, `audit-web`, `native-ci`, `native-smoke` and `preservation` `.log`/`.json` pairs record output, commands, exits, durations and observed descendant process arguments. Source manifests, contract change details, production snapshot hashes and final resource inventories remain there and are not committed.

All **250 observed owned process IDs/arguments** had exited; all **22 observed owned MongoDB database paths** were absent after fixture teardown. Ports **3100/3101** were released. All **11 pre-existing `/tmp/mongo-mem*` directories** and unrelated listeners **5173/8000/55432** were preserved. No process kills or broad directory cleanup were performed. Final `git diff --check` passed.

## Remaining work

Hosted CI for this slice remains pending until push. Broader backend JavaScript-to-TypeScript conversion/service extraction, full Phase 8, sustained/final-topology capacity and recovery, manual accessibility/camera/device checks and institutional privacy/data/deployment approvals remain open. Local proof does not establish release acceptance. No deployment or migration is authorized by this slice.
