# Automated accessibility, browser headers and public mobile lab

This is repository verification with synthetic data. It is not an accessibility certification, a field Core Web Vitals result, or proof of a production deployment.

## Reproduce

From the repository root, install the lockfiles with `npm run setup`. The browser harness owns disposable MongoDB, API port 3101 and Next port 3100; do not reuse unrelated servers on those ports.

```sh
npm run typecheck --prefix apps/web
npm run lint --prefix apps/web
npm test --prefix apps/web
API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu npm run build
API_PROXY_TARGET=http://127.0.0.1:3101 SITE_ORIGIN=https://attendance.example.edu PLAYWRIGHT_SERVER_MODE=production npm run test:browser
```

`attendance.example.edu` is a synthetic metadata origin, not a deployed site. Build and start must use the same origin and proxy target. Run the production mobile lab on an otherwise idle host. For a focused rerun, pass `-- tests/browser/accessibility.spec.ts tests/browser/public-lab.spec.ts` to the web workspace's `test:browser` command. Playwright JSON attachments and failure traces are written under the ignored `apps/web/test-results/` directory; retain the artifacts alongside a release check.

## Accessibility coverage

`apps/web/tests/browser/accessibility.spec.ts` uses the standard `@axe-core/playwright` integration, with `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa` tags. No rule is disabled and no page region is excluded. Each audited state writes and attaches the full axe result, including incomplete/manual-review findings. Zero automated violations only covers the checks axe can determine in those rendered states. The production results include incomplete `color-contrast` checks on some gradient/translucent public, auth and teacher elements; their contrast still needs manual review. These incomplete results are retained, not counted as passes.

Audited journeys include:

- Public home/about, expanded mobile menu, reduced-motion preference and keyboard skip navigation. Every audited state also checks 320px document reflow.
- Login and registration at mobile/desktop widths, password visibility and failed authentication.
- Student dashboard and scanner, including camera denial and keyboard access to manual entry.
- Teacher lecture creation and failed submission, lecture list, QR status failure/retry and the active QR display.
- Attendance correction editor, review and version-conflict error.
- Session-authority outage/retry, session list, sign-out confirmation and failed revocation.

The existing scanner suite also exercises synthetic decoded camera frames and the pinned WASM fallback. Camera hardware/permissions on real devices are not proven by that fixture. The current correction and sign-out confirmations are inline regions, not modal dialogs; no modal focus-trap claim is made.

Initial failing runs exposed a 20px password toggle, missing skip navigation/reduced-motion handling (including the private session-error shell), menu/session accessible names that omitted visible words, and insufficient contrast in active navigation, role/status selects, unmarked attendance and QR status/countdown text. UI fixes address those elements rather than weakening axe rules. A login hydration console check also caught random server/client particle styles; these now use deterministic positions. The lecture-error audit waits for the toast's entry fade to finish before measuring contrast, without excluding it from the scan.

## Response policy

Next responses and proxied API responses are checked for `nosniff`, `strict-origin-when-cross-origin`, camera permission limited to self, microphone/geolocation disabled, and CSP directives `frame-ancestors 'none'; object-src 'none'; base-uri 'self'`. The partial CSP deliberately leaves script loading unchanged so Next hydration and the scanner's WASM continue working. It is not a nonce-based script policy or a complete XSS mitigation. Hydration errors and scanner manual entry are checked, and the existing decoding regression remains required.

HSTS is not emitted on the HTTP development/test origin. Enable it at a verified HTTPS deployment boundary only after confirming TLS and subdomain policy; this repository's synthetic origin setting alone does not prove that boundary exists.

## Public mobile lab method

`apps/web/tests/browser/public-lab.spec.ts` runs only with explicit `PLAYWRIGHT_SERVER_MODE=production`; development runs report the two lab tests as skipped. Each public route receives three fresh Chromium contexts, cache disabled via CDP, 390×844 CSS-pixel viewport, device scale 1, touch/mobile emulation, 4× CPU slowdown, 150ms added latency, 200,000 bytes/s download and 93,750 bytes/s upload. The server is local production Next over HTTP. This models neither a named physical handset nor Internet server latency beyond the configured throttle.

PerformanceObservers start before document code. Each sample waits for load plus five seconds without scripted interaction, recording LCP, FCP, layout-shift entries, long tasks and document/resource transfer sizes. CLS uses the maximum session-window score (1s gap, 5s maximum), excluding shifts with recent input. The reported blocking time sums `max(duration − 50ms, 0)` for long tasks starting after FCP through the observation window. It is a bounded lab diagnostic, not Lighthouse's TBT calculation. No INP or field percentile is reported.

Missing LCP/FCP or unsupported observer types fails the test; zero long tasks/zero layout shifts can legitimately produce zero blocking time/CLS. The JSON artifact records the browser version, exact conditions, budgets and all samples with resource paths and sizes. Initial regression budgets are median LCP ≤4,000ms, every-sample CLS ≤0.1, median observation-window blocking time ≤600ms and every-sample transfer ≤1,000,000 bytes. These are lab regression limits, not a claim that all Core Web Vitals are good.

## Evidence and remaining gates

The 2026-12-07 verification used Node 22.23.5 and Chromium 159.0.8154.6:

- Configured-origin production build: passed, including Next lint/type checks.
- Production browser regression excluding lab: **93/93 passed (1.1 minutes)**. This includes all eight accessibility journeys, 24 axe state reports with zero determined violations, unique visible skip destinations, real Mongo-backed sign-in/revocation, and existing synthetic camera/WASM decoding checks.
- Isolated production mobile lab: **2/2 passed (42.2 seconds)**, six total cold samples. No budget was raised after measurement.
- Web typecheck, strict lint and six existing unit test files passed again after the final production/lab runs. The production build also ran lint/type checking after the final content-target changes.

| Route | LCP samples (ms) | Median LCP (ms) | Maximum CLS | Blocking-time samples (ms) | Median blocking time (ms) | Maximum transferred bytes |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | 636, 604, 604 | 604 | 0 | 84, 90, 81 | 84 | 164,270 |
| `/about` | 596, 596, 596 | 596 | 0 | 82, 83, 87 | 83 | 168,828 |

Every home sample transferred 164,270 bytes across the document and 11 resources; every about sample transferred 168,828 bytes across the document and 12 resources. These numbers describe this bounded run with the conditions above. They do not predict a field percentile, INP, another handset, Internet origin or deployment edge.

The final run corrected an earlier regression in which the new public skip link pointed at an empty, invisible anchor. Skip destinations now target real content containers on public/authenticated pages and session-error screens. The final 93-test run retained the existing public-fragment assertion and passed it.

Raw JSON is written to `apps/web/test-results/*/public-mobile-lab.json` and `*-axe.json`, with path-based Playwright attachments even when tests pass under the default list reporter. A subsequent browser run clears that directory. This session preserved its complete outputs at `/tmp/sih-accessibility-production-browser-artifacts-20261207` and `/tmp/sih-accessibility-production-lab-artifacts-20261207`, plus a combined lab report at `/tmp/sih-public-mobile-lab-20261207.json`. Logs are `/tmp/sih-accessibility-production-build.log`, `/tmp/sih-accessibility-production-browser.log`, and `/tmp/sih-accessibility-public-lab.log`. These local retention paths are evidence from this session, not durable CI storage; retain fresh artifacts with future release checks.

Manual screen-reader reading/order, keyboard review across all screens, 200%/400% zoom, low vision and cognitive review, real camera/browser/device checks, final HTTPS headers at the actual edge, and field LCP/CLS/INP remain external gates. Institutional privacy/data approval and wider rollout are not established by synthetic checks.
