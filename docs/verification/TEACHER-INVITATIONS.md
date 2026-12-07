# Teacher invitation implementation evidence

Date: 2026-12-07. Approved Q3 bounded implementation following `d108c42`; admission/feature configuration is a coordinated separate slice (`5f24b2d`). This evidence does not declare institutional approval, deployment readiness, Phase 8 completion or capacity acceptance. All executed database/HTTP/CLI fixtures are synthetic and disposable.

## Behavior and boundaries

The existing `POST /api/auth/register` accepts an optional `inviteToken` for teacher activation only when the plain `teacherInvitesEnabled` service input is exactly `true`. Its controller obtains the boolean from the configured `req.app.locals.features.teacherInvites`. Configuration defaults `TEACHER_INVITES_ENABLED` to false; there is no new public issuance route, administrator role or email provider. Student registration, CSRF, bcrypt password hashing, session cookies/rotation and public account DTO allowlisting retain their existing behavior. Teacher requests without the enabled feature and valid token keep the existing generic policy 403.

The offline CLI validates bounded input, operator identity, exact HTTPS origin and a nonexisting output path before any connection. Default dry-run does not generate a token or connect/write. Explicit `--apply` generates 32 cryptographically random bytes, stores only SHA-256 as the MongoDB primary key, and writes an exclusive mode-0600 file containing the registration fragment link and expiry. Unknown/repeated arguments, unsafe input/output and identity errors fail with redacted output. A trusted operator's explicit issuer identity is stored in the invitation audit record. File/database delivery is not one transaction; the runbook describes interruption/uncertain-write reconciliation and forbids delivery before applied success.

Invitation records pin normalized email, trimmed case-sensitive employee ID and department, issuer identity, creation/expiry and eventual consumer/time. Explicit API dependency `validator@13.15.35` promotes the already locked and installed transitive version used by express-validator; it adds no new runtime package or framework. CLI normalization uses exactly its existing default email semantics, including Gmail/Googlemail aliases. The institution must approve those semantics for its identity policy before real use.

Acceptance reads the invitation in the existing bounded transaction, creates the pinned teacher account, consumes the invitation with a nonexpired/unconsumed compare-and-set, and rotates the session in that same transaction. The expensive bcrypt save hook precedes the first write; invitation locking therefore does not surround password hashing. Concurrent requests produce one account/session; replay, invalid/expired token, identity mismatch, existing account collision and teacher attempt-quota exhaustion use the same generic policy refusal. Database failure rolls user, invitation consumption and session changes back together. Invitation issuer/hash/token/consumption fields are never added to the public user DTO.

The existing registration page enters teacher mode only for a syntactically valid `#invite=` fragment. It clears the current address and every string in cloned history state while preserving router structure and non-JSON values/cycles, retains the secret only in the mounted form's ref, hides public role/cohort selection and sends it only in the authorized registration body. Explicit retry preserves the token; reload requires reopening the original private link. Expiry/replacement/sign-in help remains visible. The public student form and disabled institution-managed teacher choice remain, with its role selector contrast corrected.

The canonical registration request and generated declarations gain the optional field; the API still has 27 operations and unchanged response shapes. `teacherinvitations` needs only MongoDB's built-in primary-key index. `autoCreate:false` avoids introducing an empty collection merely by importing the disabled model. No migration/index or academic-data cleanup was added. Existing recovery code enumerates actual collections rather than a fixed invitation count; expiry rejects acceptance and does not purge issuer/consumer audit records or set legal retention.

## Builder verification

| Check | Result |
| --- | --- |
| Invitation RED before implementation | 6 expected failures for missing invitation implementation, exit 1 |
| CLI RED before implementation | Missing CLI caused default/apply behavior failures, exit 1 |
| First invitation/CLI GREEN | 10/10 passed, 2 suites, exit 0; 6.020 s |
| Focused invitation/auth/session/validation regression | 62/62 passed, 6 suites, exit 0; 43.426 s |
| Final invitation + CLI including account-collision refusal | 11/11 passed, 2 suites, exit 0; 6.963 s |
| Browser RED | Existing form retained token fragment, exit 1 |
| Browser security regression | Detected original token inside Next history state after address-only cleanup; exit 1 |
| Final invitation and existing forms Chromium | 7/7 passed, exit 0; 19.8 s (development server) |
| Canonical contract generation and drift check | Passed; 27 operation IDs retained |
| Root API/web typecheck | Passed |
| `npm ls validator` | Both API and express-validator resolve deduplicated 13.15.35, exit 0 |
| `git diff --check` | Passed |

Focused commands, from `apps/api`:

```sh
node --test --test-concurrency=1 tests/teacher-invitations.test.js tests/teacher-invitations-cli.test.js tests/auth-service.test.js tests/browser-sessions.test.js tests/auth-contract.test.js tests/auth-contract-metadata.test.js tests/validation.test.js
node --test --test-concurrency=1 tests/teacher-invitations.test.js tests/teacher-invitations-cli.test.js
```

Browser command, from `apps/web`:

```sh
npm run test:browser -- tests/browser/teacher-invitations.spec.ts tests/browser/forms.spec.ts
```

Native fixture commands ran outside the restricted sandbox solely to start owned loopback MongoDB/API/web test processes. No live environment or student data was used. Private logs remain under `/tmp/sih-teacher-invitations-{red,cli-red,green,regression,final,browser-red,browser-green,types,types-final,contract,contract-final,contract-generate,dependency}.log`. Final production/browser validation, audit and independent review are parent-coordinated checks; this document does not substitute development Chromium checks for those gates.

Operator procedure and rollout/rollback/storage limitations: [Teacher invitation runbook](../TEACHER-INVITATIONS.md). The named institutional issuer, approved identity/delivery/privacy policy and deployment remain external acceptance gates; the feature stays off until those decisions are recorded.
