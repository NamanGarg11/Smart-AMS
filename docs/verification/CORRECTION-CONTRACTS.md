# Attendance correction and audit transport contracts

Date: 2026-12-01. Bounded ADR-003/Phase 8 slice. Full Phase 8 acceptance remains open. All fixtures use synthetic accounts and an owned MongoDB 8.2.6 memory replica set; no real student data or deployment is involved.

## Scope

| Method | Path | Operation ID |
| --- | --- | --- |
| PUT | `/api/attendance/lecture/{lectureId}/student/{studentId}/override` | `correctAttendance` |
| GET | `/api/attendance/lecture/{lectureId}/student/{studentId}/audit` | `getAttendanceAudit` |

These two existing operations extend the partial OpenAPI contract to **25 operations over 22 paths**. Parsed deep comparison against `8bac89c` preserved all **23 prior operations over 20 paths**, and all **127 prior components**. The YAML change inserts only the new paths/schemas and updates the document coverage description; it does not reserialize prior definitions. New blocks use existing header, error, quota and transaction references where their envelopes match. No runtime schema loader, validation library, API/model/middleware/policy change, dependency or lockfile change is introduced.

The existing Axios `correct` and `getAudit` methods now use canonical generated request/query/response types. The audit UI uses the generated audit-entry alias; its editable attendance projection remains the existing report projection. Historical omitted/null audit timestamps display **Not recorded** instead of an invalid date or an invented epoch. A focused browser regression covers both forms. No correction flow, retry, cancellation or expected-revision behavior changes.

## Existing write behavior

A teacher must own the lecture. Trusted exact Origin, a non-cross-site request and cookie-bound CSRF validation run before body parsing/authentication. Authentication, ID syntax validation and teacher role precede the feature gate. With `attendanceOverrides` disabled, the route returns 404 before body/controller/ownership checks. With it enabled, a lecture must exist, be non-deleted, have active/completed status and a truthy frozen-roster timestamp. The target must appear in that frozen roster; current cohort movement does not replace eligibility. Uneditable lectures return 409, foreign owners/unlisted targets 403 and missing lectures 404.

The JSON object accepts exactly `status` (`present`, `late`, `absent`), `reason` and `expectedRevision`. The server trims reason first and accepts **3–1000 JavaScript UTF-16 code units**. Surrounding raw padding can exceed 1000 before trim. JSON Schema's Unicode code-point length keywords cannot express that exact rule, so the canonical schema describes the authoritative check without false minLength/maxLength constraints. HTTP fixtures exercise trimmed minimum/maximum, padding, surrogate pairs and rejection above the UTF-16 bound. `expectedRevision` is required: null when there is no record, zero for an unversioned legacy row, otherwise the reviewed nonnegative safe integer. Numeric strings are not coerced. The global URL-encoded parser exists, but its strings cannot express the required JSON numeric/null revision semantics; the operation declares JSON input only.

Stale reviews, attendance natural-key duplicates and lifecycle/concurrent correction conflicts return 409. Attendance, its append-only audit and the lecture attendance revision commit atomically. Existing replica-set concurrency/deletion-race tests remain unchanged; the new tests do not substitute mocked CAS calls for real race evidence. A new manual row uses `TEACHER_OVERRIDE`; an existing scanned row retains `QR_SCAN` and its original QR evidence. Legacy source can be omitted/null. Success exposes only `id`, `status`, optional/nullable `source`, `revision` and `lastCorrectedAt`; private device/QR metadata and audit reason/actor are absent. An accepted MAX_SAFE_INTEGER reviewed revision increments to MAX_SAFE_INTEGER+1: the response does not promise safe-integer arithmetic beyond the existing implementation.

**Historical defect, subsequently resolved:** At contract commit `2cbd0da`, ID syntax accepted uppercase hex but the write roster lookup compared a lowercase stored student ID with the raw path string, allowing an eligible uppercase target to return 403. Lecture and audit lookups cast normally. That inconsistency was never an approved eligibility rule. The separately bounded [ObjectId value-comparison fix](CORRECTION-ID-NORMALIZATION.md) now resolves uppercase and mixed-case targets to the same frozen student; the historical contract verification below remains evidence for its original source.

## Existing owner audit behavior

Safe GET requires authenticated teacher ownership and no CSRF header. It remains readable when corrections are disabled and for owned soft-deleted lectures. There is no target existence, student-role, cohort or frozen-roster validation; missing/unlisted/nonstudent target IDs can return empty 200. Missing lecture is 404 and foreign ownership 403.

The closed authorized audit DTO intentionally includes the reason, request ID, actor ID, attendance/lecture/student IDs and before/after snapshots. These owner-authorized fields are not private-device leakage. The audit model has no version key. Before can be null, and historical lean rows can omit before or createdAt; createdAt and snapshot markedBy/markedAt may also be null/omitted. Snapshot status/revision and the core identifiers, reason, request ID and after snapshot remain required. Historical snapshot revision is a Number in the model; generated snapshots normally use integers. The schema captures that historical model type without widening every field to arbitrary corrupt data.

Ordering is `createdAt` descending, then `_id` descending, before pagination. Page/limit default to 1/10 and cap at 100000/100; each must serialize as one positive decimal scalar, without leading zero, sign, whitespace, fraction or repeated value. The shared report parser validates startDate/endDate/subject/class/section but audit retrieval ignores them; unknown keys are also ignored. Dates must be real YYYY-MM-DD values with start ≤ end and at most 366 days between supplied bounds. Text has at most 100 UTF-16 code units. Axios callers retain numeric page/limit types and normal serialization; there is no new unbounded query option.

## Shared transport failures

Writes share 60/account/minute and reads share 180/account/minute. Admission denial is coded 429 with Retry-After. Readiness/draining/counter 503 sets Retry-After: 1; session-authority failure retains cookies without it. Correction transaction busy/uncertain 503 uses the existing transaction envelopes without Retry-After; transaction timeout/global response timeout use their distinct existing 504 envelopes. Controller fallback 500 contains no code or body requestId, while unexpected global 500 includes requestId. X-Request-ID remains the correlation header. Early CORS denial is uncoded and precedes API privacy headers; CSRF denial is coded. Global JSON/URL-encoded parsing has a 64 KiB limit, including supplied GET bodies: malformed supplied JSON is 400 and oversize input 413.

New representative real HTTP checks cover correction/audit routing, unsafe-before-parser behavior, early CORS, read/write admission, draining, audit storage fallback, audit-insert rollback and real correction transaction busy/uncertain outcomes. Existing auth/QR/report tests retain the broader shared authority/parser/response-timeout fault coverage. This is not a duplicate exhaustive fault matrix for each endpoint, nor an independent injected proof of every declared status on each route.

## Implementation verification

The first real HTTP RED produced **2/2 failures**, each solely because the actual 200 success lacked its operation validator. The immediate canonical GREEN passed **2/2**. Expanded HTTP checks passed **13/13** before final metadata/compatibility refinement. Final focused serial checks passed **29/29** in **14.969 seconds**: 13 new real HTTP checks, 3 metadata checks and 13 unchanged override regressions. Generation, contract schema/drift checking, root API/web typecheck, parsed preservation and `git diff --check` passed.

```sh
node --test --test-concurrency=1 apps/api/tests/correction-contract.test.js apps/api/tests/correction-contract-metadata.test.js apps/api/tests/overrides.test.js
npm run contract:generate
npm run contract:check
npm run typecheck
git diff --check
```

Private mode-0600 local logs are `/tmp/sih-correction-contract-red.log`, `/tmp/sih-correction-contract-green.log`, `/tmp/sih-correction-contract-focused.log`, `/tmp/sih-correction-contract-generate.log`, `/tmp/sih-correction-contract-check.log`, `/tmp/sih-correction-contract-types.log` and `/tmp/sih-correction-contract-preserved.log`. They are ephemeral local evidence and are not committed. The final failpoint fixture uses an independent admin connection, turns off its own fault, kills only the tracked transaction session and reconnects only its owned replica-set connection.

## Independent verification and remaining work

Source was frozen after the focused checks above. Both independent code/contract reviews found **no blocking issues**. They identified optional fixture cleanup hardening: nested finally blocks should ensure the independent control connection closes and the owned app connection reconnects even if killSessions fails. The subsequent [ID-normalization slice](CORRECTION-ID-NORMALIZATION.md) implements that deferred test-only hardening while preserving owned-session cleanup and the real transaction fault assertions.

Independent root `npm test` passed **310/310 API tests across 24 suites** in **58.128 seconds**, and **14/14 web unit tests** in **1.261 seconds**; the combined command completed in **60.347 seconds**, with no failures/errors/skips. Actual private unit evidence is `/tmp/sih-correction-contract-independent-20261201/unit.log`. Independent semantic comparison confirmed all 23 prior operations, 20 paths and 127 components remained unchanged, with exactly two new operations/paths.

Fresh independent contract/schema drift checking (**1.692 seconds**), root API/web typecheck (**2.943 seconds**), zero-warning strict lint (**2.536 seconds**) and `git diff --check` passed. A fresh production build passed in **15.914 seconds**, using the synthetic `SITE_ORIGIN=https://attendance.example.edu` and `API_PROXY_TARGET=http://127.0.0.1:3101`. These settings do not deploy a site or contact that publication host.

The full production Chromium suite passed **84/84 checks** in **50.8 seconds** (command wrapper **51.699 seconds**), including the new omitted/null historical audit-date regression, with no retries or failures. The independent build/browser commands used the same synthetic origin and loopback proxy:

```sh
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu npm run build
API_PROXY_TARGET=http://127.0.0.1:3101 \
SITE_ORIGIN=https://attendance.example.edu \
PLAYWRIGHT_SERVER_MODE=production npm run test:browser
```

Fresh API and web dependency audits each reported **zero vulnerabilities**. Final integrity verification confirmed all **255 frozen source files** unchanged; the frozen source-manifest SHA-256 is `3c88c5d6d355b67e23e6cafc1fca7439eca695ed0cbfc554edf039cd71264575`. All **171 captured owned processes** exited, all **25 captured owned MongoDB argument/database paths** were removed, and **11 baseline directories** were retained. Ports 3100/3101 are free; unrelated listeners on 5173/8000/55432 were preserved. No unrelated process or directory was selected for cleanup.

The independent evidence directory `/tmp/sih-correction-contract-independent-20261201` has mode 0700 and its files mode 0600. `final-summary.json` has SHA-256 `0b7133b394219bf56ec051f854a1ef54ed543d1c22e7f20b16fbdd3164dbb3cb`; `evidence-sha256.json` records evidence checksums. These are private ephemeral local artifacts, not committed evidence payloads. Local independent verification is complete for this bounded contract slice. No hosted CI success for this correction slice, deployment or publication is claimed.

Scanner/marking and retired QR retrieval contracts, broader backend TypeScript conversion/service extraction and full Phase 8 remain open. The uppercase write-ID defect is resolved in the linked follow-up. Capacity, managed recovery, manual accessibility/camera review, privacy/data approvals and institutional/deployment gates remain open. This contract slice neither performs a migration nor authorizes deployment or claims release acceptance.
