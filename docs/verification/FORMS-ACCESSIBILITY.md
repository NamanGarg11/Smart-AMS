# Form feedback and request reliability

Date: 2026-11-30. This is a bounded Phase 8 slice for lecture creation and student registration; it does not complete Phase 8 or certify WCAG conformance.

## Implemented scope

- Lecture creation has a visible page heading, logical section headings, associated labels, native text bounds matching the existing backend limits, and same-day end-after-start feedback. Date/time controls remain native, backend validation remains authoritative, and past dates remain allowed. The default day uses the existing Asia/Kolkata `attendanceDay()` helper.
- Create requests have a synchronous single-flight guard, a busy status, retained values, and persistent focusable errors. Failure guidance asks the teacher to review the lecture result before explicitly retrying. Leaving the page aborts client work and suppresses late notification/navigation; optional `AbortSignal` support goes through the existing shared CSRF/request budget.
- Registration has a visible page heading, associated labels, autocomplete for the email sign-in credential and new passwords, backend-aligned basic bounds and password guidance. Password mismatch is associated inline feedback rather than `window.alert`; passwords over 72 UTF-8 bytes are rejected without truncating pasted input. Existing global auth mutation/session gates remain authoritative; a local ref keeps busy feedback coherent during repeated synchronous submits. Self-registration remains student-only.
- Remaining notification imports in AuthContext, lecture creation and teacher attendance use the root Sonner renderer. The teacher attendance page otherwise remains unchanged. Removed unused `react-hot-toast` and its exclusive `goober` dependency; `csstype` remains at the same version with npm's resulting dev-optional annotation. No dependency versions changed.

## Verification

All commands below ran locally. Implementation browser runs used default development server mode with `PLAYWRIGHT_SERVER_MODE` unset; independent full-suite verification and the final strengthened form run used the production build with `SITE_ORIGIN` unset and the loopback API proxy. All browser runs were serial and did not overlap a Next build or source edits.

| Check | Result |
| --- | --- |
| Baseline `forms.spec.ts` before implementation | RED: 6 failures on missing visible headings/label associations; delayed-profile gate itself already showed “Checking your session”, then its label assertion failed. Clean baseline log: `/tmp/sih-forms-red.log`. |
| Email credential autocomplete regression, before its correction | RED: expected `autocomplete="username"`, received `email`; `/tmp/sih-forms-credential-red.log`. |
| `npm run typecheck` | Exit 0; `/tmp/sih-forms-typecheck.log`. |
| `npm run lint` in `apps/web` | Exit 0, zero warnings; `/tmp/sih-forms-lint.log`. |
| `npm test` in `apps/web` | 13 passed, 0 failed; `/tmp/sih-forms-unit.log`. |
| `env -u PLAYWRIGHT_SERVER_MODE npm run test:browser -- forms.spec.ts sessions.spec.ts csv-export.spec.ts overrides.spec.ts --reporter=line` in `apps/web` | 20 passed, 0 failed (37.5s); `/tmp/sih-forms-green-final.log`. The filename filter also selects the existing real-proxy `live-sessions.spec.ts` check. |

Independent parent-workflow verification, before the final test-only strengthening:

| Check | Result |
| --- | --- |
| Clean web install and dependency audit | Install passed; audit reported 0 vulnerabilities; `/tmp/sih-forms-verified-install.log`, `/tmp/sih-forms-verified-audit.log`. The install reported two scripts blocked by the configured npm allow-scripts policy. |
| Web unit/type/lint checks | 13 unit tests passed; typecheck and zero-warning lint passed; `/tmp/sih-forms-verified-unit.log`, `/tmp/sih-forms-verified-typecheck.log`, `/tmp/sih-forms-verified-lint.log`. |
| Production build | Passed; `/tmp/sih-forms-verified-build.log`. |
| Full production browser suite | 70 passed, 0 failed (46.8s); `/tmp/sih-forms-verified-browser.log`. |
| Source/dependency integrity | 198 source files compared without differences during verification; no dependency version changes, only the intended package removals/annotation; `/tmp/sih-forms-verified-integrity.log`. |
| Strengthened pending-navigation check and final form run | After independent verification, the test now awaits the released route handler's completion and a browser rendering turn before checking no late notification/navigation. `env -u SITE_ORIGIN PLAYWRIGHT_SERVER_MODE=production npm run test:browser -- forms.spec.ts --reporter=line` in `apps/web`: 6 passed, 0 failed (6.9s); `/tmp/sih-forms-strengthened-browser.log`. Fresh typecheck and zero-warning lint also passed: `/tmp/sih-forms-strengthened-typecheck.log`, `/tmp/sih-forms-strengthened-lint.log`. No production source changed after the full-suite verification. |

The six form scenarios exercise labelled keyboard submission; India next-day default at 19:00 UTC with browser timezone America/New_York; overnight rejection; persistent outage feedback and retained values; explicit retry; synchronous double submission with one POST and coherent busy feedback; pending-create navigation cancellation; mismatch and UTF-8 limits with zero POSTs/no native alert; successful teacher/student destinations and actual Sonner notifications; and delayed session authority without transient access denial. Existing focused checks cover cookie sessions, CSRF explicit retry, CSV and audited overrides.

The initial green runs found test-selector ambiguity with Next's separate route-announcement alert and required label markers. Form alerts are now scoped to the form, and the date lookup tolerates its required marker. One early interrupted run was contaminated by in-progress edits and is not used as RED evidence; the recorded clean baseline was restored from HEAD and rerun before implementation resumed.

## Limits and remaining work

Client cancellation cannot guarantee server rollback. Lecture creation has no server idempotency key or atomic duplicate-creation constraint in this slice; its existing duplicate precheck is not atomic. Review the result before retrying an uncertain mutation. No automatic POST retries were added.

Subsequent evidence: the [atomic lecture identity slice](ATOMIC-LECTURES.md) adds a full unique identity index after the required write-paused audit/backfill/index migration. It does not add an idempotency key or automatic mutation replay, and no real-database migration has been applied. The form slice's measurements above remain historical.

This is Chromium automation with synthetic fixtures, plus the selected existing Next → Express → disposable MongoDB session check. It does not replace manual assistive-technology, browser, password-manager, contrast, zoom or institutional acceptance testing. The production build and browser verification described above were local; no deployment, migration, real student data or institutional privacy approval was performed. Teacher attendance read-error recovery and India-time rendering remain separate work.

Subsequent work: [teacher attendance recovery and IST display](TEACHER-ATTENDANCE-RECOVERY.md) is delivered as a separate bounded slice; this record preserves the form slice's historical evidence.
