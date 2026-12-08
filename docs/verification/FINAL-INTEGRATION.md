# Integrated code verification

Date: 2026-12-08. Runtime service conversion: `f2d78cd`. This record combines the
delivered service, admission, cohort, invitation and accessibility slices. It is
not production deployment, institutional approval or final-topology acceptance.

Checks used Node 22.23.5 and npm 12.2.3. Application runtime/transport and
canonical/generated contracts remained unchanged. The API suite was rerun after
a bounded load-heartbeat formatter and its test were added; that diagnostic
change does not alter application behavior, workload or acceptance budgets.

| Check | Observed result |
| --- | --- |
| Root `npm test` | API **411/411**, web **14/14**; no failures, cancellations or skips |
| Root `npm run contract:check` | Schema/declaration drift passed, exit 0 |
| Root `npm run typecheck` | Strict API services/contracts and web passed, exit 0 |
| Root `npm run lint` | Zero-warning lint passed, exit 0 |
| Configured-origin production build | Passed, exit 0 |
| Full production Chromium | **95/95 passed**, including accessibility, scanner/WASM, live-session checks and invitation UI; exit 0 |
| Production-only API installation/import | `npm ci --omit=dev` passed; all seven native TS services and `createApp` loaded without a loader or development packages; no socket/listener attempts and Mongo disconnected |
| Independent service/email review | No Critical/Important findings; required rollout-policy and negative-fixture improvements completed |
| `git diff --check` | Passed |

Build/browser commands used `API_PROXY_TARGET=http://127.0.0.1:3101` and
`SITE_ORIGIN=https://attendance.example.edu`; browser execution also used
`PLAYWRIGHT_SERVER_MODE=production`. The origin is synthetic metadata, not a
deployment. The 95-test suite includes the two production-only public lab tests.
Health, Stop, logout and revocation retain their authorization/CSRF requirements.

## Dependency remediation and CI

The API audit reported **zero vulnerabilities**. The initial web audit found
vulnerable development transitive `minimatch` and `tar`. Compatible resolution
updated minimatch to 11.0.11 and the existing Tailwind 4 compiler packages from
4.1.13 to 4.3.5, removing the vulnerable tar chain. The completed update audited
the final web tree with **zero vulnerabilities**. No Next/React major upgrade or
new runtime framework was introduced. Type/lint/build and all 95 production
browser checks passed after the dependency change.

The frontend CI job now builds and tests in explicit production mode with the
same synthetic origin/proxy target; the public lab no longer silently skips in
that job. It retains synthetic Playwright/axe/lab artifacts for seven days using
the verified [upload-artifact v7.0.2 release](https://github.com/actions/upload-artifact/releases/tag/v7.0.2).
YAML parsing and the production/artifact settings were checked locally. Hosted CI
execution remains pending until push; local verification is not a hosted-CI pass.

## Final public lab and evidence retention

The final build retained the unchanged lab budgets and all 24 axe-state reports.
Determinate automated axe checks found no violations in those states; incomplete
checks remain available for manual review.

| Route | Median LCP | Maximum CLS | Median observation-window blocking | Maximum transferred bytes |
| --- | --- | --- | --- | --- |
| `/` | 572 ms | 0 | 74 ms | 164,317 |
| `/about` | 588 ms | 0 | 81 ms | 168,878 |

The exact throttling, sampling window, browser method and limits are in
[accessibility/lab evidence](ACCESSIBILITY-LAB.md). These are synthetic lab
measurements, not field INP or a WCAG conformance certificate.

Private ephemeral logs: `/tmp/sih-final-{all-tests,contract,types,lint,build,browser}-20261208.log`;
audit/update logs: `/tmp/sih-final-{api-audit,web-audit,web-audit-fix,web-compiler-update}-20261208.log`.
The original failing web-audit logs remain historical; the compiler-update log
records the final zero-vulnerability result. Successful browser/axe/lab files were
copied to `/tmp/sih-final-browser-artifacts-20261208`. Production-only installation,
import, hash and cleanup proof is under `/tmp/sih-final-prod-api-evidence-1f0nvneq`.
The owned temporary production copy was removed; no live data or environment file
was copied. Runtime/config/test hashes matched the 245-file freeze; the subsequent
intentional CI-only change is recorded separately by this commit.

## Remaining acceptance

Final serial capacity/recovery observations are recorded separately. Institutional
privacy/age/retention/issuer and contributor permissions, actual hosting/ingress,
live-data migration, managed database recovery, manual accessibility/device work
and field/deployed discovery remain release gates. Optional infrastructure and
model-backed AI remain conditional. See [release gates](../RELEASE-GATES.md).

The final API rerun after the diagnostic-only heartbeat addition passed **411/411**
in 61.967 s; web units passed **14/14**. The complete performance-tool unit
selection passed **27/27**. Heartbeats whitelist bounded aggregate fields and
completed phase outcomes, with no response bodies, credentials or early pass claim.
