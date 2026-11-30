# Teacher attendance recovery, India time and table basics

Date: 2026-11-30. This is a bounded Phase 8 slice. Full Phase 8/M1/M2 acceptance and manual accessibility review remain open.

## Implemented scope

The teacher lecture-attendance page separates initial loading, HTTP 404 and retryable service/network failures. Initial failures have persistent guidance and an explicit retry. A failed refresh retains the previously loaded roster, actual statistics and any unknown denominators, with a visible stale-data warning until a successful reload. Loading and errors cannot expose another route's retained lecture data.

Both lecture and roster GET helpers accept an optional AbortSignal through the existing shared ten-second client budget. Replacing a read or leaving the page aborts both requests; failure of one read aborts its sibling. A local generation and route check fences success/error/loading updates from older reads. This adds no automatic retries or state-management dependency.

The correction editor remains mounted during refreshes, preserving unsaved reasons. Its reload callbacks reject failures and superseded reads, so a successful correction mutation followed by a failed/replaced GET cannot show a false save confirmation. The existing reload-before-another-save guard remains active; the reason survives failed and successful explicit reloads. Correction mutations are never automatically replayed. Server authorization, revision checks and correction/audit transactions remain unchanged.

Lecture dates use Asia/Kolkata even when the browser is in America/New_York; the backend's UTC-midnight calendar day remains the same India day. Marked timestamps use the same en-IN/Asia/Kolkata representation as the full-roster CSV, with visible IST labels. Existing audit-history timestamps retain their explicit IST display.

The status filter has an associated label. The roster table has a caption and column scopes, inside a named keyboard-focusable horizontal scroll region. Page-scoped print styles hide navigation, filters, action buttons and the correction editor, while retaining lecture identity, IST timing, actual statistics/coverage, current filtered rows and table headings. Print wrapping removes the screen-only horizontal clipping; table headings may repeat across printed pages.

## Local verification

Runs used synthetic intercepted browser fixtures and the existing disposable harness. Browser checks ran in default development mode with source frozen; no Next build ran concurrently. Checks below ran serially.

| Check | Observed result |
| --- | --- |
| Initial eight-case baseline, before implementation | RED: 6 failures, 2 passes (2.2m); missing persistent initial error/retry, refresh controls and IST display. `/tmp/sih-attendance-recovery-red.log`. |
| Refined pending-navigation cancellation and correction-failure fixture, before implementation | RED: cancellation failed with a three-second event deadline; existing correction failure/reason/reload guard passed. `/tmp/sih-attendance-recovery-red-refined.log`. |
| Superseded post-correction reload, before implementation | RED: missing refresh action; `/tmp/sih-attendance-recovery-red-superseded.log`. |
| `npm run test:browser -- attendance-page.spec.ts overrides.spec.ts csv-export.spec.ts attendance.spec.ts --reporter=line` in `apps/web`, final source | 21 passed, 0 failed (39.3s); `/tmp/sih-attendance-recovery-green-final.log`. An earlier implementation run also passed 21/21 (45.5s); `/tmp/sih-attendance-recovery-green.log`. |
| Strengthened same-lecture cancellation deadlines, after the 21-case run | `npm run test:browser -- attendance-page.spec.ts --grep 'newer same-lecture' --reporter=line`: 2 passed, 0 failed (10.0s); `/tmp/sih-attendance-recovery-cancel-final.log`. Test-only tightening; product source unchanged. |
| `npm test` in `apps/web`, final source | 13 passed, 0 failed; `/tmp/sih-attendance-recovery-unit-final.log`. |
| `npm run typecheck` in `apps/web`, final source | Exit 0; `/tmp/sih-attendance-recovery-typecheck-final.log`. |
| `npm run lint --prefix apps/web`, final source | Exit 0, zero warnings; `/tmp/sih-attendance-recovery-lint.log`. |
| `git diff --check` | Passed. |

The nine new scenarios cover initial 503 recovery versus 404; network refresh failure retaining unknown totals and an unsaved reason; older successful and failed same-lecture refreshes cancelled behind the newer result; leaving both pending reads through a real Next Link and opening another lecture before releasing old responses; successful correction followed by two failed reloads without another mutation; a replaced post-correction reload preserving the guard without false success; and India dates, keyboard filtering/empty output, table scrolling, document width at 390px and print-media visibility. Existing attendance, CSV and override cases remain green.

The initial navigation check could accept the existing ten-second timeout as cancellation. It was tightened before implementation; the refined baseline correctly failed within three seconds of navigation. The same three-second deadline was subsequently applied to both same-lecture cancellation events so the shared client timeout cannot satisfy them; both strengthened checks passed. The correction fixture was also made independent of development Strict Mode's initial effect replay. An initial lint run flagged a redundant generation increment in cleanup; removing it retains controller cancellation and the next read's generation fencing. Final browser/unit/type/lint results above use that correction.

## Final independent verification

After both reviews and the three-second cancellation checks were resolved, an independent serial run verified the frozen source in production mode. `SITE_ORIGIN` was unset; `API_PROXY_TARGET=http://127.0.0.1:3101` selected the disposable browser backend. The full browser run used the production build rather than a concurrent development server.

| Check | Observed result |
| --- | --- |
| `npm run test:web` | 13 passed, 0 failed; `/tmp/sih-attendance-final-unit.log`. |
| `npm run typecheck` | Exit 0; `/tmp/sih-attendance-final-typecheck.log`. |
| `npm run lint` | Exit 0, zero warnings; `/tmp/sih-attendance-final-lint.log`. |
| `env -u SITE_ORIGIN API_PROXY_TARGET=http://127.0.0.1:3101 npm run build` | Exit 0; `/tmp/sih-attendance-final-build.log`. |
| `env -u SITE_ORIGIN PLAYWRIGHT_SERVER_MODE=production npm run test:browser` | 79 passed, 0 failed (49.7s), including all nine new attendance cases and the actual Next → Express → disposable MongoDB session check; `/tmp/sih-attendance-final-browser.log`. |
| Frozen-source and harness integrity | All 201 tracked/untracked nonignored file hashes unchanged across verification; whitespace and generated-artifact ignore checks passed. Ports 3100/3101 and matching harness processes were released; `/tmp/sih-attendance-final-integrity.log`. |

Backend and dependency files were unchanged. API 178/178 remains the previously recorded baseline in [global attendance sorting evidence](M2-ATTENDANCE-SORT.md), not a newly executed backend suite for this frontend slice. The temporary logs above are local run artifacts, not committed fixtures or release evidence for an external environment.

## Limits and remaining work

These are Chromium automation and print-media CSS checks, not actual-printer, manual screen-reader or WCAG-conformance claims. Broader browser/device, zoom, contrast and assistive-technology review remains open. The nine new cases use synthetic intercepted API fixtures; they do not replace the existing backend security/transaction tests. No backend code, dependency versions, environment files, database indexes or real student data changed. No deployment or live migration was performed.

Client cancellation cannot prove that a mutation rolled back. If a correction response or subsequent reload is uncertain, reload and review the current result before explicitly saving again. Phase 8's remaining work and institutional release/privacy approvals remain tracked in [execution details](../EXECUTION.md).
