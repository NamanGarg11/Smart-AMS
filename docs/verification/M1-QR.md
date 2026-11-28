# M1: signed QR and roster/lifecycle foundation

Date: 2026-11-28. Implements the approved Q2 grace/acceptance policy and the Q4 roster/deletion foundation. M1 and the full ADR-005 boundary-review work are not complete.

## Implemented

New starts pin `hmac-v1` and the active key ID. HMAC-SHA256 signs the documented canonical domain/version/session/lecture/key/slot tuple. Current and previous six-second slots are accepted only while the stored session is active and within its duration. Future/stale slots, malformed/altered signatures and mismatched server bindings are rejected. Separate secret storage, deployment and rotation procedures are in [QR-KEYS](../QR-KEYS.md). Production startup validates key configuration; a new start never silently falls back to UUID tokens.

Display refresh and owner status derive tokens/images from the pinned key and current server slot, with no normal HMAC rotation writes. Status supplies a reloadable image, token dates, actual session ID and next-rotation hint in compatible response fields. Existing UUID sessions remain supported only until their recorded end, capped at 60 seconds from start; new sessions never use them. No scanner/display frontend source was changed.

Start transactionally locks the lecture lifecycle, freezes the active eligible roster, and creates both the QR payload and a token-free durable evidence row. Parallel/retried starts reuse one active session. The roster is stripped from lecture DTOs; scans and student lecture access use frozen membership once present. Legacy lectures without snapshots retain their earlier current-cohort fallback for scanning; historical roster membership is never backfilled by guessing.

Stop and expiry update session/evidence/lecture state transactionally. Repeated Stop preserves the original timestamp. An old session cannot terminate a different active session's lecture. Evidence outlives the QR payload's two-hour TTL; missing payloads can still be stopped/reconciled using retained evidence. Expired/completed lectures cannot be reopened. Lecture deletion is now a soft deletion; completed history and the frozen roster remain available for reports, while deleted scheduled lectures become cancelled. Deleted lectures are removed from ordinary lists/detail/edit/start operations.

The normal scan path remains one Attendance insert and zero session/lecture updates. HMAC rows record key ID, slot, protocol and validation `acceptedAt`. Existing-record recovery still works after Stop or payload cleanup and preserves corrections. A deterministic race fixture confirms a scan validated before Stop can finish saving afterward, as approved. This does not implement strict cross-replica Stop ordering.

## Database operations

Automatic index creation is disabled. Before first use on a fresh database or rollout to existing data, pause writes and run `npm run migrate:indexes` to preview the native-driver audit. `npm run migrate:indexes -- --apply` explicitly creates the audited User email/employee-ID, Attendance natural-key, QR session-ID, one-active-lecture and QR TTL indexes. Account identity duplicates, attendance duplicates/orphans, QR conflicts (including expired rows still active), missing transaction support or other unsafe findings block application. Legacy counter drift is diagnostic and does not block this migration. No rows or existing indexes are deleted or rewritten. Incompatible existing index options fail; review and migrate them separately rather than dropping them automatically. The audit and index builds are not a transactional snapshot: keep the write pause throughout and recheck afterward.

`npm run reconcile:sessions` closes at most 100 expired sessions per invocation, including unfinished evidence whose payload has already been cleaned up. Repeat until the count is zero. It is not a worker or a scheduler. The migration must follow reconciliation/audit review, and rollout must verify the actual required indexes. These commands were exercised only against disposable fixtures; no application/live database migration was performed.

## Verification and limits

Three pure protocol regressions failed before implementation, then passed for configuration rejection, canonical signatures/key pinning, grace boundaries and tampering. Eight initial API regressions failed against the previous implementation. Additional real replica-set/HTTP tests cover single-insert HMAC scans, allowed validation-before-Stop ordering, payload-TTL recovery, duplicate-user migration guards and idempotent clean migrations. Independent review reproduced and caught missing User indexes and missing-payload terminalization; both gained regressions and were fixed. Reviewer reran the focused tests: 17 passed.

The final full backend suite passed **59 tests, 0 failures**. `git diff --check` and documentation-link checks also passed. No frontend source or dependency version changed, no capacity guarantee was measured, and the existing dependency advisories remain open.

**Still incomplete:** the two-second validation-age check before creating a record is not a bound on driver/database commit latency. Durable `acceptedAt`/application `createdAt` and session terminal evidence exist, but owner-visible ambiguous-boundary review and delay reconciliation still need the next report slice. No exact commit timestamp, strict ordering, automatic penalty or automatic deletion is claimed. Browser scan/display smoke coverage, shared limiting, full handler deadlines and the selected browser-session cutover also remain open.
