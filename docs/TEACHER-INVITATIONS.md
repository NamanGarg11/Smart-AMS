# Teacher invitation operator runbook

Teacher accounts are institution-managed. The existing registration endpoint can activate a teacher account only when `TEACHER_INVITES_ENABLED=true` and a valid invitation matches the submitted identity. The default is `false`. Leave it off until the institution approves the named issuer, teacher identity policy, delivery channel, privacy/data handling and deployment. Local engineering verification uses synthetic identities only; it grants none of those approvals.

There is no public invitation-issuance endpoint, new administrator role or email provider. Issuance is an offline maintenance operation by a trusted operator with database access. Use the deployment's existing controlled environment to provide `MONGODB_URI`; never put a URI, invitation token or real identity in a shell command, repository file, shared log or issue. The CLI loads the existing environment with quiet dotenv behavior and prints only a redacted result.

## Prepare and review

Create an input JSON file outside the repository in an operator-only directory, with mode `0600`. The following values are synthetic examples:

```json
{
  "email": "synthetic.teacher@example.com",
  "employeeId": "T900",
  "department": "Science",
  "lifetimeHours": 24
}
```

`email`, `employeeId` and `department` are required. The lifetime defaults to 24 hours and must be an integer from 1 through 168 hours. Identity fields follow existing registration bounds. Email uses the same validator default normalization as registration: Gmail dots and subaddresses are removed, and Googlemail becomes Gmail. Employee ID and department are trimmed and remain case-sensitive. Institutional approval must account for these existing alias semantics before any real invitation is issued.

Run from `apps/api` using the approved application's exact HTTPS origin and the operator's approved audit identity. This validates input/options and output nonexistence without connecting to MongoDB, allocating a token, writing a file or changing data:

```sh
node scripts/teacher-invitations.js --input=/private/operator/teacher-input.json --output=/private/operator/teacher-invitation.json --origin=https://attendance.example.edu '--operator=Synthetic Registrar'
```

The default result is `{"applied":false,"validated":true}`. Unknown/repeated arguments, missing operator identity, non-HTTPS/non-origin URLs, input symlinks/nonregular or oversized input, unknown input fields and existing output paths are rejected. The command does not overwrite files or follow a final output symlink.

## Issue and deliver

After the institution's existing maintenance authorization, add `--apply` to the same reviewed command. Do not execute this example against a live database without that authorization:

```sh
node scripts/teacher-invitations.js --input=/private/operator/teacher-input.json --output=/private/operator/teacher-invitation.json --origin=https://attendance.example.edu '--operator=Synthetic Registrar' --apply
```

An applied operation creates an exclusive mode-`0600` JSON file containing `registrationUrl` and `expiresAt`, and inserts a hash-only MongoDB invitation. The link has the form `/auth/register#invite=<random-token>`; it contains no identity or query token. The raw 256-bit random token appears only in that private output file and recipient's link. MongoDB stores its SHA-256 hash as the primary key together with normalized identity, issuer identity and creation/expiry timestamps. Standard output is only `{"applied":true,"validated":true}`. Driver errors and input details are never printed.

Deliver the file/link privately using the institution's approved channel. The output directory must stay accessible only to the operator: a generated file precedes the database insertion and is not ready for delivery until the CLI reports applied success. On ordinary failure the CLI removes its new file. If interrupted or if a database write outcome is uncertain, do not distribute any leftover file; reconcile with the trusted database operator before issuing a replacement. File creation and database insertion are separate resources, so the CLI does not claim atomic delivery.

The recipient opens the original link, enters the invited email, teacher ID and department plus their name/password, and submits the existing registration form. The form immediately replaces the fragment in the current history entry and retains the token only in the mounted form's memory. Reloading or leaving the form clears it; the original private link must be reopened for another attempt. The invitation mode pins teacher role, omits student cohort controls and offers sign-in/replacement guidance. The public form remains student-only.

Acceptance checks the feature flag and shared sign-up quota, matches unexpired/unconsumed identity, then creates the teacher, consumes the invitation, and rotates the browser session in the same bounded MongoDB transaction. Identity and role come from the invitation. Concurrent acceptance permits one account/session; replay, identity mismatch, invalid/expired token, existing account collision and teacher quota exhaustion produce the same generic policy refusal. A failed database mutation rolls back consumption, user creation and session rotation together. A timed-out response may still have an uncertain outcome; check sign-in before explicitly retrying. Institutional support can issue a replacement only after reviewing the account/outcome.

## Storage, rollback and retention

`teacherinvitations` uses the built-in `_id` unique index; no migration or extra index is required. The model has `autoCreate:false`, so disabled app startup does not create an empty invitation collection. The offline applied insertion creates the collection when first needed. Existing dynamic recovery captures collections that actually exist; it does not assume this collection is always present.

Consumed rows keep `consumedAt` and `consumedBy` for issuer/acceptance audit. Expiry is an engineering acceptance deadline, not a legal retention period. There is deliberately no TTL index, automatic record purge or academic-data cleanup. Retention and any controlled redaction/removal require the institution's separate policy and audit process.

To stop new activation, set `TEACHER_INVITES_ENABLED=false` and restart according to deployment procedures. Existing accepted accounts and sessions retain their normal behavior; this flag does not revoke them. Unused invitations remain unusable while disabled and continue toward their original expiry. Account/session response DTOs expose no invitation hash, token, issuer or consumption metadata.
