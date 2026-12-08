# Strict native TypeScript service boundaries

Date: 2026-12-08. Bounded Phase 8 implementation after invitation commit `919dbb0`. This evidence covers the seven backend service implementations and their private typing boundaries; it does not claim that every backend model, middleware or maintenance program has been converted to TypeScript, or establish deployment/capacity acceptance.

## Implementation

All seven service implementations now live in `.ts` files: attendance marking, attendance correction, authentication/session operations, lecture operations, owned QR operations, attendance reports and teacher invitation policy/acceptance. The original seven `.js` implementations were removed. Every actual controller, direct test and invitation CLI caller imports the native `.ts` path; no compatibility facade or duplicate unchecked service logic remains. Node **22.23.5** imported all seven modules directly with no loader or runtime TypeScript dependency. Existing typed attendance planning and mark serialization remain in place.

`apps/api/tsconfig.json` retains `strict`, `noEmit`, `erasableSyntaxOnly`, `verbatimModuleSyntax` and NodeNext resolution, and now includes all services, the private native record/types module and the service compile fixture. There is no `any`, `@ts-ignore`, `@ts-nocheck`, strictness reduction or unchecked JavaScript implementation behind a typed service facade. The only added packages are development declarations: `@types/node@22.20.7`, `@types/validator@13.15.11` and the former's `undici-types` dependency. Production still uses the existing explicit validator runtime dependency and Node's native erasable TypeScript support.

The private model declarations use concrete `Model<Record>` types for unchanged JavaScript/Mongoose models. Native records preserve ObjectIds, Dates, optional/null legacy metadata, account/session hashes, frozen identities and retained QR evidence. `Lecture.create` has a narrower declaration for the existing schema's new-document defaults/timestamps; ordinary reads retain optional/null historical fields. The real MongoDB creation test asserts those defaults and the raw projection. Narrow sibling declarations describe the existing transaction, query, QR, roster, validation and rollout helper interfaces without changing their runtime implementations. These declarations are a maintained boundary to legacy code, not a claim that the model/schema implementations themselves are compiler-checked.

Service arguments/results are concrete. Known marking callers require a student actor; IDs accept their actual string/ObjectId forms; correction callers must explicitly provide feature policy and the canonical numeric/null reviewed revision. Runtime checks still reject malformed JavaScript callers. Public DTO definitions are reused with explicit native ObjectId/Date substitutions where appropriate, retaining optional/null historical fields. Newly created lecture output uses `NativeCreatedLecture`; correction write postconditions retain required status/revision/time while historical source remains optional/null. Raw caught error metadata exposes unknown scalar values, and duplicate-key inspection first checks for an object; known query-error tagging still mutates the original caught error and all transport mappings remain unchanged.

No transaction budgets, query/write ordering, canonical IDs, ownership/frozen-roster rules, concurrency guards, cookie/CSRF policy, attendance corrections or QR lifetime rules were changed by the type conversion. A separate correctness issue discovered during review was fixed in the same working slice, as recorded below.

## Reviewed email-validation correction

Issuance and HTTP validation accepted valid long TLDs and non-Gmail plus-addressing, while the old `User` model regex rejected them. A real invitation therefore failed with HTTP 503 during account creation. Tests reproduced both the disconnected model validation failure and actual HTTP `503` versus expected `201` before the fix.

The new strictly checked `utils/accountIdentity.ts` uses the existing validator's email validation plus the 254-character bound. The model, invitation identity validation and HTTP registration/login validation share that predicate. Existing model trim/lowercase setters and HTTP/issuer default email normalization are preserved; there is no stored-account normalization migration, password change, student/cohort validation change or feature-flag change. Valid `teacher@example.education` and `teacher+science@example.edu` now activate successfully, with the non-Gmail plus retained. Malformed/oversized input remains rejected. Gmail/Googlemail aliases still collide: student duplicates keep the existing generic 400, and invitation collisions keep generic teacher-policy 403 with the invitation unconsumed. Teacher activation remains disabled by default.

## Builder verification

All database fixtures were synthetic owned disposable replicas. No live data, institutional invitation issuance or deployment was used.

| Check | Result |
| --- | --- |
| First strict service compile | Exposed ten unknown/nullability issues; corrected before integration |
| Native Node import smoke | All seven `.ts` services imported; exit 0 |
| Initial native service/direct/HTTP selection | **59/59 passed**, 10 suites, exit 0; 27.064 s |
| Email validation RED | **2 expected failures / 9 checks**: old model rejection and HTTP 503; exit 1; 3.399 s |
| Email/invitation/auth/session/validation regression | **64/64 passed**, 6 suites, exit 0; 44.408 s |
| Final reviewed attendance/correction/lecture/identity/cohort selection | **58/58 passed**, 7 suites, exit 0; 22.297 s |
| Final API strict compile and contract fixtures | Passed, exit 0 |
| Declaration-only emit to private `/tmp` | Passed, exit 0; no inferred `any` in emitted service/type declarations |
| `git diff --check` and old service-import scan | Passed; no runtime `.js` service references remain |

`tests/types/services.contract.ts` has eleven checked negative expectations: wrong actor role, numeric resource ID, string revision with otherwise valid policy, missing policy, invented registration role, wrong QR ID type, missing transaction, serialized string/date confusion, private roster exposure, nullable new-default counters and wrong correction result revision. Positive assertions pin native identities/timestamps, nullable legacy fields, canonical result shapes, rollout booleans, report coverage and numeric/non-any session summaries. Unused negative expectations fail the strict compile. The earlier attendance planner and mark compile fixtures remain included.

From `apps/api`:

```sh
npm run typecheck
node --test --test-concurrency=1 tests/attendance-service.test.js tests/attendance-correction-service.test.js tests/auth-service.test.js tests/lecture-service.test.js tests/lecture-service-errors.test.js tests/query-qr-services.test.js tests/query-service-errors.test.js tests/teacher-invitations.test.js tests/teacher-invitations-cli.test.js tests/feature-cohorts.test.js
node --test --test-concurrency=1 tests/teacher-invitations.test.js tests/teacher-invitations-cli.test.js tests/auth-service.test.js tests/browser-sessions.test.js tests/auth-contract.test.js tests/auth-contract-metadata.test.js tests/validation.test.js
node --test --test-concurrency=1 tests/attendance-service.test.js tests/attendance-correction-service.test.js tests/lecture-service.test.js tests/lecture-service-errors.test.js tests/lecture-contract.test.js tests/lecture-identity.test.js tests/feature-cohorts.test.js
```

Native checks required execution outside the restricted sandbox to bind owned loopback MongoDB/HTTP listeners. Private logs: `/tmp/sih-typed-services-{first-compile,second-compile,contracts,final-types,reviewed-types,native-import,focused,reviewed-focused,final-declarations}.log`, `/tmp/sih-account-email-{red,green}.log`. Declaration artifacts remain under `/tmp/sih-typed-services-final-declarations` and are not committed.

Parent-coordinated full API/web tests, production browser/build, contract drift, audit and independent review remain integration gates. This document records the builder's focused evidence and does not substitute it for those final checks. The institution's privacy, identity/issuer, deployment and final-topology acceptance requirements remain open.
