# Public social preview

Implementation and independent verification: 2026-11-30. Both independent reviews reported no actionable findings.

This bounded Phase 9 slice adds a fixed **Smart Attendance** social card. It does not complete Phase 9, approve a publication domain or establish indexing, rankings, social-platform rendering, accessibility conformance or release readiness.

## Behavior and boundaries

- `/social-preview` renders a 1200 × 630 PNG using Next.js 15 `ImageResponse`, JSX and the existing dark purple public palette. Copy names the working product, its teacher/student audience, rotating QR attendance, teacher reports and attendance forecasts. It contains no people, QR code, token, contact details, statistics or outcome guarantees.
- Only the existing home/about `publicMetadata` calls add OG/Twitter images. A validated `SITE_ORIGIN` is required; unset origins omit images and retain the small summary Twitter card. Configured origins use `summary_large_image`, an absolute image URL, dimensions and descriptive alt text. Shared constants define the path, dimensions and alt text. Root/private metadata remains without image URLs, canonical URLs or public schema.
- The route has no request parameter, authentication, database or external asset dependency. It uses the installed framework's bundled default Latin font; public HTML retains its existing system stack. The handler is static with a one-day revalidation interval and explicit `public, max-age=86400, s-maxage=86400` cache policy, replacing `ImageResponse`'s one-year immutable default. It returns `X-Robots-Tag: noindex, nofollow`. No root `opengraph-image` file is introduced, so private pages cannot inherit a file-based image.
- Sitemap remains limited to `/` and `/about` when an origin is configured; the image route is not a sitemap entry. Existing origin validation is preserved, with no Host/forwarded-header or localhost fallback. The synthetic HTTPS origin below is a test fixture, not a selected publication domain.

## Test-first evidence

Before implementation, `npm test --prefix apps/web` failed the new configured social-image contract: **13 passed, 1 failed**, with image metadata undefined (`/tmp/sih-social-red-unit.log`). The production endpoint check failed **404 instead of 200** before the route existed (`/tmp/sih-social-red-browser.log`).

After implementation, the web unit suite passed **14/14**, including configured/unset image metadata, origin validation and sitemap allowlisting. Typecheck and strict zero-warning lint passed. An initial typecheck caught a `.ts` import-extension mismatch; shared constants were moved into the existing discovery module and typecheck passed afterward. Logs are `/tmp/sih-social-{unit,typecheck,lint}.log`.

Commands from the repository root (build/test pairs run serially):

```sh
npm test --prefix apps/web
npm run typecheck --prefix apps/web
npm run lint --prefix apps/web
env -u SITE_ORIGIN API_PROXY_TARGET=http://127.0.0.1:3101 npm run build --prefix apps/web
env -u SITE_ORIGIN PLAYWRIGHT_SERVER_MODE=production PUBLIC_QA_ARTIFACTS=true npm run test:browser --prefix apps/web -- public-pages.spec.ts --reporter=line
SITE_ORIGIN=https://attendance.example.edu API_PROXY_TARGET=http://127.0.0.1:3101 npm run build --prefix apps/web
SITE_ORIGIN=https://attendance.example.edu PLAYWRIGHT_SERVER_MODE=production PUBLIC_QA_ARTIFACTS=true npm run test:browser --prefix apps/web -- public-pages.spec.ts --reporter=line
```

Both production builds succeeded. The focused production suite passed **8/8** with the origin unset (7.6 seconds) and **8/8** with the synthetic configured origin (6.5 seconds). Logs are `/tmp/sih-social-build-{unset,configured}.log` and `/tmp/sih-social-browser-{unset,configured}.log`. The framework reports `/social-preview` as static with a one-day revalidation interval; public pages remain static and private pages remain dynamic. Playwright emitted its existing `NO_COLOR`/`FORCE_COLOR` environment warnings; no application or assertion failure occurred.

The endpoint check verifies status without redirects, PNG MIME/signature/IHDR dimensions, noindex, bounded nonimmutable production caching and byte-for-byte identical output with synthetic query values and spoofed Host/forwarded headers. Browser checks verify rendered home/about image metadata when configured, no image metadata when unset, and no inherited image metadata across sampled auth/account/student/teacher pages. Existing public navigation, FAQ/schema, sitemap and private noindex/no-store checks remain in the same suite.

The actual PNG is saved at `/tmp/smart-ams-social-preview.png` (local artifact, not committed). Implementer and root visual inspection found the product title, audience and all three features legible and within the canvas, with no clipping or private content. No visual changes were requested.

## Independent final verification

The final source was checked independently against baseline `343993a`; no source changes were needed after either review.

| Check | Result | Local evidence |
| --- | --- | --- |
| `npm test --prefix apps/web` | **14/14** passed | `/tmp/sih-social-final-unit.log` |
| Root `npm run typecheck`, `npm run lint` and `npm run contract:check` | Passed; API then web typecheck, strict zero-warning web lint and unchanged generated contract | `/tmp/sih-social-final-{typecheck,lint,contract}.log` |
| Production builds with origin unset and `https://attendance.example.edu` | Both passed | `/tmp/sih-social-final-build-{unset,configured}.log` |
| Full production Chromium suite, origin unset | **80/80** in 49.7 seconds | `/tmp/sih-social-final-browser-unset.log` |
| Production public-page selection, synthetic configured origin | **8/8** in 6.0 seconds | `/tmp/sih-social-final-browser-configured.log` |
| Supplementary production HTTP probes | Exact home/about OG/Twitter URL, alt, dimensions and canonical values; two sitemap entries; sampled private/auth pages omit images, canonical and schema and retain noindex/no-store | `/tmp/sih-social-final-http.log` |
| PNG request-independence and cleanup | 1200 × 630 PNG, explicit one-day public/shared cache, noindex and no Set-Cookie; identical bytes with changed Host, query, forwarded headers, Cookie and GET body while API absent. All 236 source hashes unchanged; backend and lockfiles unchanged; ports 3100/3101 and owned fixtures/processes clean | `/tmp/sih-social-final-http.log`, `/tmp/sih-social-final-integrity.log` |

The unset full-browser invocation was initially rejected by npm 12 with `EUNKNOWNCONFIG` while forwarding CLI flags, before any tests ran (`/tmp/sih-social-final-browser-unset-cli-attempt.log`). The corrected root command passed all 80 tests; this was a tool-invocation issue, not an application failure. Existing Node module-type and Playwright color-environment warnings remain nonfailing. The ignored `.next` output contains the synthetic configured-origin build and is not deployment evidence. No backend suite was rerun for this frontend-only slice; root typecheck and contract checks cover the unchanged API interface.

## Remaining work

Full Phase 9 remains open. Measured lab/field Web Vitals, physical devices, broader manual accessibility review, institutional wording/privacy/publication approval, real domain/hosting configuration and deployed social-platform cache/render checks remain open. No deployment, provider integration, real-data access, domain purchase or external asset service was performed.

Reference: [Next.js 15 ImageResponse](https://nextjs.org/docs/15/app/api-reference/functions/image-response) documents JSX/CSS PNG rendering and response header options. Installed Next 15.5.29 `dist/compiled/@vercel/og/index.node.js` reads `noto-sans-v27-latin-regular.ttf` from the bundled directory; `dist/server/og/image-response.js` supplies the default cache headers overridden here. [ADR-011](../adr/011-public-discovery.md) defines the public-only discovery boundary.
