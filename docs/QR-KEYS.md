# QR signing keys and rollout

New sessions use `hmac-v1`: HMAC-SHA256 over the JSON array
`["smart-attendance/qr","hmac-v1",sessionId,lectureId,keyId,slot]`.
Slots are `floor(serverMilliseconds / 6000)`. Accept current and previous
slots only, while the session is live. Key IDs and the protocol are pinned
at start; they cannot be selected by a scan or changed on refresh.

Store keys in the hosting provider's secret store and inject them as
`QR_SIGNING_KEYS` (JSON object mapping key IDs to 64 lowercase hex characters)
and `QR_ACTIVE_KEY_ID`. Use an independent random 256-bit key, not JWT_SECRET.
For local synthetic development, generate a key with
`node --input-type=module -e "import { randomBytes } from 'node:crypto'; process.stdout.write(randomBytes(32).toString('hex'))"`
and place it only in the ignored backend `.env`. Never commit or log real keys.
IDs contain 1–32 letters, digits, underscores or hyphens. Configure the same
keyring on every API replica and keep clocks synchronized.

Rotation procedure:

1. Generate a fresh key and new ID in the secret store. Add it to every
   replica's keyring while keeping the current active ID unchanged.
2. Verify all replicas can load both keys, then change the active ID on all
   replicas. Already-started sessions keep their original key ID.
3. Keep the old key available until every session pinned to it has ended
   (maximum new-session duration 60 seconds), plus deployment/clock-skew
   allowance. Retain token-free session evidence independently of key removal.
4. Remove the old key from every replica. Missing keys fail closed. During a
   compromise, stop affected active sessions and remove the key immediately;
   students rescan a newly started allowed session. Do not reopen completed
   lectures as a recovery shortcut.

Deploy server support consistently before sending HMAC payloads to students.
Only already-existing legacy UUID sessions are supported, capped at 60 seconds
from their recorded start and their stored end time. New starts never fall back
to legacy when a key is missing. A rollback must preserve HMAC verification and
terminal evidence; pause scanning rather than restoring the legacy-only server.
Changing the keyring does not require or authorize a database data migration.
