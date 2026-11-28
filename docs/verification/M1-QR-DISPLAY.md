# M1 QR display reliability

Date: 2026-11-29. This bounded slice fixes the teacher QR display and its status-loading page. It does not complete M1 or change the approved six-second current/previous-slot or validation-before-Stop policies.

## Delivered

- Refresh DTOs include the authoritative session expiry and active state. The browser also preserves existing expiry when a compatible response omits it.
- Temporary refresh/storage errors return a safe retryable 503 with `Retry-After`; confirmed ended sessions retain 400. The browser therefore does not mislabel a storage outage as expiry.
- Inactive/expired sessions never render a scannable image. Images older than the current/previous signed-slot window are hidden while waiting for recovery. A 401/403 refresh response removes the private image immediately.
- Refresh requests are serialized; each next automatic refresh is scheduled after the preceding request settles. Cleanup cancels pending work. A synchronous Stop guard prevents duplicate clicks and ignores late refresh results while Stop is pending or confirmed.
- Failed refreshes and Stop operations show visible errors and reviewed retries. Stop leaves the page open with the ended state after server confirmation. Notifications use the existing mounted Sonner renderer.
- Initial status requests are cancelled on navigation and support retry. Status, refresh and Stop HTTP requests have a 10-second Axios timeout after dispatch.

## Verification

Before implementation, the backend refresh contract assertion failed because `endTime` was absent. Initial browser regressions reproduced inactive-session images, overlapping refreshes and missing outage feedback. The expiry browser test was strengthened to wait for the refreshed image/state before asserting expiration: its first version could pass against the old implementation by observing expiry before React applied the refreshed response.

The first post-fix browser run exposed a test-clock setup problem: timers created before `page.clock.install()` were outside the controlled clock, so two tests never dispatched their expected refresh. Installing the clock before navigation resolved that harness issue; the six focused cases then passed. An additional regression verifies a denied refresh removes the private image.

Final verification: **113 backend tests**, **3 frontend unit tests** and **27 Chromium checks** passed. The browser suite includes 26 synthetic intercepted API cases and one actual Next → Express → disposable MongoDB session flow. Frontend typecheck and production build passed; ESLint retained 21 warnings and no errors. Both dependency audits still report zero findings. Local documentation links and `git diff --check` passed. Hosted CI and production ingress were not exercised.

A final backend regression reproduced the old 400 response for a simulated storage failure. It passes after explicit ended-session error codes separate confirmed termination from retryable 503 failures, and also verifies a confirmed stopped session still returns 400 without leaking the internal storage message. Independent review found no actionable issues in this distinction, lifecycle/cancellation, Stop ordering, expiry merge or stale-image handling. The reviewer ran `git diff --check`; implementation checks above were run separately rather than attributed to the reviewer.

## Limits and rollback

The QR timeout covers dispatched HTTP requests. An uncached CSRF bootstrap in the request interceptor is still unbounded and can delay a request before dispatch; broader API/bootstrap deadlines remain open. Client clock skew, background-tab/mobile timing, real camera permissions/hardware and multi-replica capacity require their remaining checks. Camera/manual submission unification is a separate next slice.

No production deployment, real student data or live migration was performed. This adds response fields without changing token validity or schema/index requirements. Roll back the display/API changes together; preserve the selected authentication and attendance policies. See the [execution plan](../EXECUTION.md) for the remaining phase gates.
