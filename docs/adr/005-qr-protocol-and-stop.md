# ADR-005: derived HMAC tokens and an explicit Stop contract

Status: Implemented for signed tokens, pinned keys, approved grace, transactional lifecycle and retained evidence; boundary review/delay reconciliation remains incomplete. [Verification](../verification/M1-QR.md), [key operations](../QR-KEYS.md).

Accountable owner: Project owner Naman Garg; backend lead and teacher reviewer remain unassigned.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Keep `sessionId` as an opaque session identifier, and keep outer QR JSON fields `sessionId`, `lectureId`, `teacherId`, `token`, `timestamp`. Replace per-refresh random-token persistence with a versioned HMAC over unambiguous canonical encoding of domain/version, session ID, server-derived lecture ID, key version and server time slot:

```text
slot = floor(serverTimeMilliseconds / 6000)
token = HMAC-SHA256(qrSigningKey, canonical(domain, version, sessionId, lectureId, keyId, slot))
```

This is an approved application protocol direction using documented primitives, not a new cryptographic algorithm. Use a separate protected QR key, trusted bounded key IDs, synchronized replica clocks, safe key rotation, bounded parsing and equal-length timing-safe comparisons. Never trust a client-provided timestamp/lecture binding or expose the key. Validate session ownership for display/status and current server session/cohort state for scanning. Node 22 documents [createHmac](https://nodejs.org/docs/latest-v22.x/api/crypto.html#cryptocreatehmacalgorithm-key-options) and [timingSafeEqual](https://nodejs.org/docs/latest-v22.x/api/crypto.html#cryptotimingsafeequala-b).

`POST /api/qr/refresh/:sessionId` remains a compatible owner-authorized display endpoint, but derives token/image without a token-state database write. Status fields (`currentToken`, `tokenGeneratedAt`, `tokenAge`, next rotation) are derived DTOs; `scannedCount` is an indexed Attendance count. Define `needsRefresh` against the displayed slot or a documented rotation hint, rather than a stored-token age that no longer exists. The initial/reloaded image and actual sessionId must work immediately. Session authorization still requires database reads; “stateless token” does not mean “no database access.”

**Approved validity policy (2026-11-28):** rotate display every six seconds; accept current and previous slots, which gives roughly 6–12 seconds from capture of the current display, capped by session end and stop. Current-slot-only validity can be nearly zero near a slot boundary. Never accept future slots or arbitrary client timestamps. The 60-second session does not extend because a previous slot is allowed. Keep the grace policy server-authoritative and versioned; measure honest-user expiry rejection and clock skew.

**Approved Stop policy (2026-11-28):** acceptance at the server validation point, followed by the unique insert. Stop atomically records authoritative `stoppedAt`; reads observing Stop reject new attempts. A validation that races with Stop may commit later. Record bounded validation-to-insert delay, reject/revalidate excessive delay, and reconcile the narrow ambiguous interval using timestamps, clock-skew budget and retained evidence. Flag for teacher review, never silently delete or penalize a valid record. `acceptedAt` alone cannot prove strict cross-replica ordering.

If strict “no insert may commit after Stop” is required, retain stronger synchronization as an explicitly costed alternative and benchmark it. A read-only check inside a transaction does not supply that guarantee. Do not label strict ordering and boundary reconciliation equivalent.

Start/Stop/lecture updates may still use short transactions and conditional lifecycle predicates to prevent duplicate active sessions and partial terminal state. Keep a database one-active-session invariant; reconcile expired rows before replacement. The missing `Lecture` import and partial-stop regression are fixed in Phase 2 before any auth rewrite. Preserve minimal terminal-session/audit evidence beyond the current two-hour QR payload TTL until reconciliation and approved retention complete; purge live token material independently. Completed lectures cannot be reopened initially, per the approved Q4 default.
