# M1 camera/manual scanner reliability

Date: 2026-11-29. This is a bounded scanner slice. Full M1, accessibility, capacity and deployment acceptance remain open.

## Delivered

Camera detections and manual entry use one submission function, validation, request guard and confirmation/error flow. The synchronous guard prevents same-frame submissions through either path before React renders the disabled controls. Successful confirmation stops the camera, clears pasted data and invokes the same dashboard navigation callback. The callback's timer is cancelled on navigation.

Pasted/detected data is bounded to 4096 characters and must be a JSON object containing nonempty string session/lecture/token fields. The server remains authoritative for IDs, HMAC signatures, slot validity, roster/ownership, corrections and the natural-key uniqueness rule. No client-side token verification or changed grace/Stop policy was introduced.

Visible inline status/error messages and the mounted Sonner renderer replace scanner-only toast feedback. Failed submissions keep pasted data for an explicit retry and stop automatic camera submissions. Ambiguous network failures direct the student to check history before retrying; there is no automatic mutation replay or claim that cancelling the browser request rolls back a server write. Replayed records show their recorded status, including a teacher correction to absent.

Camera failure exits scanning and exposes manual/teacher-assisted recovery guidance. The textarea has an associated label/help text. Requests accept an AbortSignal, cancel on unmount and use a ten-second timeout after dispatch. Raw QR data and duplicate timestamps are no longer written to localStorage or application logs. Mounted and camera-enabled refs fence delayed results after navigation/Stop; a generation captured by each keyed camera instance fences old detections/errors after Stop→Start.

## Verification

Focused browser regressions initially reproduced missing manual confirmation, malformed payloads reaching the API, independent pending state and invisible failure feedback. Independent review identified a pending decoder result starting a new marking request after Stop/navigation; both delayed-decoder cases reproduced that failure before lifecycle guards were added. The Stop→Start case is checked separately so an old camera run cannot act as the new run. The added network-loss replay case preserves input and displays the latest teacher-corrected status; navigation cancellation checks an actual failed browser request and no delayed redirect.

The synthetic camera fixture uses `canvas.captureStream()` and the installed scanner/decoder, with no hardware permissions or real student data. The decoder's bundled JavaScript expects ZXing WASM 2.1.2; serving the independently installed transitive 2.2.1 WASM caused a reproducible WebAssembly mismatch. The fixture now downloads the exact declared decoder version, verifies its exported SHA-256, caches it under the temporary directory and serves it locally during browser decoding. CI caches that verified artifact. A writable media-method mock allows the WebRTC adapter to wrap it normally; the initial read-only mock caused a fixture runtime error, rather than an application camera denial. Delayed-result cases deliberately control detector completion independently of the real-decoding case.

The first Stop→Start check could pass before an unwanted POST reached the request observer because its fixture omitted the CSRF token returned by the real profile API. Matching that profile contract and checking the restarted camera state reproduced one unwanted marking request. Adding the camera generation fence resolved it. Independent final review found no actionable issues in the guarded lifecycle, shared submission, response compatibility or decoder fixture.

Final local checks on Node 22.23.5/npm 12.2.3: **3 frontend unit tests and 38 Chromium checks passed**. Eleven scanner cases include actual synthetic-frame decoding, all three delayed-result lifecycle cases, manual validation/same-frame submissions, network-loss replay, camera denial and pending-request cancellation. The full browser suite includes one actual Next → Express → disposable MongoDB session integration; the other 37 cases intercept synthetic API responses. Typecheck and production build passed; lint retained 20 warnings and no errors. The final 390px camera-denied screenshot was visually inspected with readable textarea text and no horizontal overflow. Documentation links and `git diff --check` passed. No standalone backend suite rerun was needed for this frontend-only slice; hosted CI remains unexecuted.

An initial full run passed 37 cases and stopped on an ambiguous Attendance History link selector in the new cancellation test. The cancellation event had already succeeded; making the link exact resolved the fixture failure. Visual inspection also found inherited low-contrast textarea/history text, corrected with explicit foreground/background colors before the final full run.

## Remaining limits

This does not prove physical camera compatibility, screen-reader/timing accessibility, background-tab behavior or capacity. A first uncached CSRF bootstrap can still delay a mutation before its dispatched-request timeout. The deployed scanner library still fetches its pinned decoder from its CDN on first use; the test cache does not alter production networking. The existing three-second success navigation is preserved across both entry paths; wider timing/accessibility review remains open. Teacher-assisted editing remains subject to its server flag and institutional workflow.

No deployment, live database migration or real student data was used. Rollback scanner, API adapter and navigation changes together; retain server-side idempotency, correction history, CSRF/session policy and signed-token rules. See the [execution plan](../EXECUTION.md) for wider phase acceptance.
