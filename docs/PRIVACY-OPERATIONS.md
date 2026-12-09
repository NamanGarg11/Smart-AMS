# Student-data operations and institutional approval

Status: engineering preparation, not institutional approval or a legal determination.
Project decision owner: Naman Garg. Institutional privacy reviewer, rights-case
operator, incident commander and deputy: **not supplied**. Only synthetic records
may be used until the approvals in [ADR-012](adr/012-privacy-and-provenance.md)
are recorded. No model provider or analytics recipient is configured by this work.

## Processing inventory

| Store or transfer | Fields and purpose | Access and recipients | Retention decision still required |
| --- | --- | --- | --- |
| User | Name, normalized email, employee/student ID, department, role, class/section, password hash, activity and session epoch | Account holder; identity checks and authorized report projections; trusted database operators | Account lifetime, academic identity retention, deactivation versus erasure |
| Lecture and frozen roster | Teacher identity, schedule, subject, cohort, student IDs/names/email snapshots, lifecycle/deletion state | Owning teacher; eligible student schedule; database operators | Academic-record period; retain frozen eligibility without fabricating past enrollment |
| Attendance | Student/teacher and lecture snapshots, status, timestamps, source, revisions, optional IP/user-agent and signed QR evidence | Own student record; lecture owner; authorized exports | Academic records and dispute evidence; decide whether IP/user-agent can be removed sooner |
| AttendanceAudit | Actor and student/lecture IDs, reason, before/after status, revision, marking time and request ID | Owning teacher audit view; controlled investigation | Independent audit retention and legal holds; never silently rewrite an audit |
| QRSession and SessionEvidence | Session/lecture/teacher IDs, protocol/key ID, timing and Stop/expiry evidence | Owning teacher display; internal scan validation | Payload cleanup is separate from retained evidence needed for boundary review |
| AuthSession | Hash of cookie secret, public session ID, user ID, credential tag, revocation and expiry | Own session management; session authority | Existing absolute-expiry TTL is a technical cleanup policy; backup retention separately approved |
| AuthAttempt and RequestCounter | Hashed quota keys, counts and expiry | Internal admission and trusted operators | Existing TTLs are technical abuse windows; do not infer institution-approved backup retention |
| TeacherInvitation | Token hash, normalized invited identity, issuer identity, expiry and consumption metadata | Trusted issuing operator and acceptance transaction | No automatic audit deletion; approve expiry/consumption retention independently |
| Browser and network | HttpOnly session cookie, in-memory CSRF/invitation token, authenticated API bodies | Browser and same-origin API; hosting ingress if selected | No invitation token in local/session storage or URL query; provider log policy must be verified |
| CSV/print and logical backups | Authorized academic/report projections or private typed database archive | Exporting teacher/student where authorized; approved backup operators | Export handling, backup expiry, encryption, access revocation and restore/re-delete procedures |
| Application/ingress logs | Request ID and bounded failure classification; infrastructure may record IP/URLs | Named operational responders, once assigned | No raw passwords, cookies, QR/invitation tokens or student request bodies; approve provider retention |
| Local verification artifacts | Synthetic fixture IDs, aggregate timings and owned-process/resource results | Project developers; ignored/private artifact storage | Remove synthetic artifacts when no longer needed; never substitute real student exports |

The inventory must be checked against actual deployed collections, providers and
export consumers before approval. The institution must supply age range,
processing purpose/basis, notice text/version, any guardian process, required
response/notification clocks, retention periods and processor agreements. This
document selects none of those facts on its behalf.

## Rights and grievance procedure

1. Receive a case through an institution-approved channel; record a random case
   ID, request category, received time, responsible operator and applicable clock.
   Do not put student records or credentials in a public issue tracker.
2. Verify the requester through the institution's identity process. A claimed
   student ID, email message or forwarded QR image alone is insufficient.
3. Check authority and scope. Students see their own reports; teachers see their
   own lectures. Database access does not create an institution-wide product role.
4. Produce the minimum authorized access/export response. Review CSV formula
   safety and transfer the result through an approved private channel.
5. Route attendance correction to the lecture owner and the existing audited
   override workflow. Retain the reason, reviewed revision and append-only audit;
   a request is not permission to change grades or attendance automatically.
6. For erasure/withdrawal, obtain the reviewer's decision on academic retention,
   legal holds, dependent frozen snapshots, audits, invitations and backups.
   Record approved scope before implementing a reviewed migration. There is no
   blanket delete endpoint or unapproved scheduled student-data purge.
7. Record execution evidence and the response, close or escalate the case, and
   review backup restoration so approved removals are reapplied before release.

## Incident runbook

1. Create a private incident ID; record detection time, affected service and
   factual indicators. Page the named responder/deputy; these names must exist
   before production use.
2. Contain the relevant access path: drain an affected API, disable an optional
   feature, revoke affected sessions or remove a compromised signing key under
   the existing key/session runbooks. Do not disable CSRF or revive legacy JWTs.
3. Preserve restricted evidence with timestamps, integrity hashes and access
   records. Never copy raw credentials or complete student datasets into logs.
4. Determine affected fields, subjects, time window and processors. Distinguish
   confirmed disclosure from a hypothesis. Coordinate provider evidence requests.
5. Have the institutional reviewer confirm applicable notification recipients,
   deadlines and approved wording. Do not invent a legal reporting clock here.
6. Restore a compatible artifact/configuration, reconcile accepted attendance,
   rehearse recovery and verify authorization before reopening traffic.
7. Record corrective actions, evidence-retention decision, communications and
   a follow-up owner/date. Rotate secrets through approved storage, not Git.

## Synthetic tabletop acceptance

Run these cases with a teacher reviewer and privacy/operations representative;
record actor, timestamps, result and evidence link. **Not yet performed with the
institution**, and not satisfied merely by automated tests.

| Scenario | Required result |
| --- | --- |
| Student requests another student's history | Identity/scope denied; no exported record |
| Student disputes a mark; owner reviews a concurrent edit | Expected-revision conflict prompts reload; one committed correction has one audit |
| Erasure request includes legally retained academic history | Reviewer decides scope and backup handling before any destructive change |
| Forwarded invitation or exposed session cookie | Revoke/expire the appropriate credential; verify no new unauthorized authority |
| API lost after accepting a scan | Check durable attendance identity before retry; never overwrite a teacher correction |
| Backup restored after approved erasure | Reapply approved changes/holds and verify before making the restored service live |

Use [release gates](RELEASE-GATES.md), [session cutover](AUTH-CUTOVER.md),
[recovery tooling](performance/LOCAL-RECOVERY.md) and the
[index migration procedure](EXECUTION.md#migration-and-rollback-protocol) together.
