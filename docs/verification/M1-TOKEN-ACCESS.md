# M1 continuation: deny student live-token retrieval

Date: 2026-11-28. Implements the student-token restriction approved in [Q4](../../PLAN.md#seven-decision-groups). Follows scan and availability commits `43ee76d` and `ca208e6`.

Students can no longer obtain live QR payloads/tokens through `GET /api/attendance/qr/:sessionId`. For authenticated students the legacy path consistently returns HTTP 403 for own-cohort, foreign-cohort and nonexistent sessions. It performs no session lookup or expiry mutation. Other role/auth checks remain in place. The old disclosure controller was deleted rather than retained behind a flag.

Teachers continue to use the existing owner-authorized `/api/qr/status/:sessionId` and `/api/qr/refresh/:sessionId` routes. Actual student attendance marking still submits a QR captured from the teacher display to `/api/attendance/mark`. No frontend source references the retired token-fetch route, and scan/display frontend code did not change in this slice.

## Verification

Both focused regressions first failed against the old code: a student obtained HTTP 200 with a live token, and fetching an expired session returned 410 and deactivated it. After the fix the full backend suite passed **42 tests, 0 failures** against disposable replica sets and real HTTP/child processes. The two new tests cover own/foreign/nonexistent session denial without QR disclosure, continued teacher status access, and no mutation when the denied session is expired. Existing tests cover teacher ownership, valid scans, retry/correction safety and process lifecycle.

`git diff --check` and local documentation-link validation passed. No live database or production deployment was used. The rest of Q4, HMAC/lifecycle work, browser-session cutover, reports and the planner remain pending implementation; this security fix does not complete M1.
