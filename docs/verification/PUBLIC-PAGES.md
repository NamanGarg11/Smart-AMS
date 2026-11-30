# Public pages: accuracy, server rendering and discovery

Verified: 2026-11-30.

This bounded Phase 9 slice corrects the public home/about pages under the working name **Smart Attendance**. It does not complete the full public discovery, performance, accessibility or deployment milestone.

## Delivered behavior

- Server-rendered headings, feature descriptions, workflow, visible FAQ, calls to action and footer. No initial opacity hides the primary content. Native mobile navigation works without JavaScript. Existing private authentication/session behavior is retained; the root AuthProvider has not been rewritten.
- Copy describes implemented QR lecture sessions, teacher/student views, frozen lecture rosters, history/reports/CSV, deterministic forecast planning, and optional institution-enabled teacher assistance. QR limits, incomplete historical coverage and forecast limits are explicit. Unrelated ERP/Vidhya AI features, unsupported statistics, proxy-prevention guarantees, fabricated contacts/legal links and broken placeholder destinations are removed.
- Public page-specific metadata and a matching visible FAQ JSON-LD document. JSON serialization escapes `<` before insertion into a script. There are no ratings, organization/contact assertions, prices or private student fields in the schema.
- Optional server-side `SITE_ORIGIN`, validated at Next startup/configuration. It must be an exact HTTPS DNS origin: no whitespace, credentials, paths, trailing slash, queries, fragments, IP literals or local-only hostnames. Nondefault HTTPS ports are accepted. Validation is syntactic; operators must still approve and control the real publication domain. No DNS request or host-header inference occurs.
- Without `SITE_ORIGIN`, public pages omit canonical/OG URLs, sitemap contains no entries, and robots contains no host or sitemap URL. With an explicitly configured origin, only `/` and `/about` appear in sitemap and canonical/OG URLs. No domain has been selected or configured here; `.env.example` has a commented example only.
- The API sets `X-Robots-Tag: noindex, nofollow` alongside existing no-store in its readiness middleware, covering ready and unavailable responses. A real 401 proxy check showed that Next external rewrites dropped the configured Next response header, so the header is set at the API response boundary instead. No router/authentication/model behavior changed.
- Auth/account/student/teacher pages have inherited noindex/nofollow metadata and response headers. Their server layouts use `dynamic = 'force-dynamic'` to render private/authentication HTML at request time without shared route caching; public pages retain static rendering. Public pages opt into index/follow individually, so canonical URLs and FAQ schema do not leak into private pages. Robots allows private HTML to be crawled so its noindex can be seen, and disallows `/api/`. Authentication remains the data boundary.
- Replaced the build-time Google font fetch with a consistent system font stack. Removed unreferenced public carousel/animation scaffolding, its unused dashboard screenshot asset, and their `swiper`/`framer-motion` dependencies after checking source imports. No remaining dependency version changed.

## Local verification

Synthetic fixtures only; no real environment file or student records were read. Baseline focused browser tests failed against the old headings, missing FAQ/navigation/discovery and missing noindex behavior before implementation. Origin/serialization tests first failed for the absent implementation.

Commands from the repository root:

```sh
npm run typecheck --prefix apps/web
npm run lint --prefix apps/web
npm test --prefix apps/web
npm audit --prefix apps/web --audit-level=high
node --test apps/api/tests/http.test.js
PUBLIC_QA_ARTIFACTS=true npm run test:browser --prefix apps/web -- public-pages.spec.ts --reporter=line
```

Typecheck and strict zero-warning lint passed. Frontend unit tests passed (13). Frontend dependency audit reported zero vulnerabilities. The focused Chromium browser suite passed all 6 checks in development mode (19.4 seconds). The focused backend HTTP suite passed 11 tests, including the new unavailable-API header assertion (observed failing before the header was added). Visual screenshots of home/about at 390 and 1280 pixels are `/tmp/public-{home,about}-{390,1280}.png`; these local artifacts are not committed. Root review identified a mobile sign-in wrap, corrected with responsive navigation spacing and a nonwrapping sign-in label; the final focused rerun passed after that adjustment, with additional 320-pixel overflow and sign-in wrapping checks.

A follow-up adds a private/authentication HTML `Cache-Control: no-store` assertion and force-dynamic layouts. Development mode is already uncached and cannot provide red/green evidence for the layout change. The historical 6/6 result above predates this assertion; the final production runs below verify it.

The focused checks cover home/about content and mobile navigation with JavaScript disabled, all public internal destinations and fragments, matching visible FAQ/schema facts, public metadata/discovery contracts, and private HTML/API noindex responses. Origin unit checks exercise valid/unset/invalid origins, absence of guessed URLs, the public sitemap allowlist, and script-closing input escaping.

## Review follow-ups

The mobile anchor regression first failed because the target heading was inside the viewport but covered by the open fixed header (`elementsFromPoint` identified the header above it). A small native-details client island now closes on link selection. On mobile the header scrolls with the document, preserving native no-JavaScript navigation without covering the selected section; desktop navigation remains fixed. The regression checks both Features and How it works with JavaScript enabled and disabled, using target geometry and the actual hit-test stack.

The public/session/live-session focused browser selection passed **16/16** in development mode after this fix (37.7 seconds). Screenshots `/tmp/public-mobile-anchor-{true,false}.png` show the selected heading with and without JavaScript. These are local verification artifacts only.

Two test fixtures were tightened without changing session/transaction application behavior. An earlier full production browser run passed **60/61**, failing the cookie logout check: its trace showed that immediate navigation could cancel logout dispatch. The check now awaits the successful POST response and login-page transition before starting another navigation. An earlier full API run passed **165/176**, with 11 failures after injected commit error 91 invalidated the application pool used for failpoint cleanup. The uncertain-Stop fault test now uses an independent bounded MongoDB admin client, closes it in `finally`, and still releases only its captured synthetic transaction session. The focused QR lifecycle suite passed **14/14** (11.8 seconds); the final serial regression below passed after these fixture fixes. The earlier failed runs remain historical evidence, not passing results.

## Final verification, 2026-11-30

Independent review found no actionable issues. The final verification used synthetic fixtures and disposable replica-set databases; no deployment or live-data migration occurred.

| Check | Observed result | Local log (not committed) |
| --- | --- | --- |
| Clean `npm ci --prefix apps/api` and `npm ci --prefix apps/web` | Both succeeded; web reported two blocked optional install scripts under the existing npm policy, then checks/build succeeded | `/tmp/sih-public-{api,web}-ci.log` |
| `npm audit --prefix apps/api --audit-level=high` and web equivalent | Both reported 0 vulnerabilities | `/tmp/sih-public-{api,web}-audit.log` |
| Root `npm test`, serial API then web | API **176/176**, web **13/13**, zero failures | `/tmp/sih-public-final-unit.log` |
| Root `npm run typecheck` and `npm run lint` | Both succeeded; lint uses `--max-warnings=0` | `/tmp/sih-public-final-{typecheck,lint}.log` |
| Production build with `SITE_ORIGIN` unset, `API_PROXY_TARGET=http://127.0.0.1:3101` | Succeeded | `/tmp/sih-public-final-build-unset.log` |
| Full Chromium suite with `PLAYWRIGHT_SERVER_MODE=production`, origin unset | **62/62** in 43.8 seconds | `/tmp/sih-public-final-browser-unset.log` |
| Production build with `SITE_ORIGIN=https://attendance.example.edu` and the same proxy target | Succeeded | `/tmp/sih-public-final-build-configured.log` |
| Configured-origin production `public-pages.spec.ts` | **7/7** in 5.9 seconds; metadata/discovery, no-JS content/navigation, private noindex/no-store and mobile anchors checked | `/tmp/sih-public-final-browser-configured.log` |
| Supplementary configured-origin private HTML probe | All five sampled routes returned 200, no-store, noindex/nofollow header and metadata, no canonical and no JSON-LD | `/tmp/sih-public-final-private-responses-cwd.log` |

Both production builds report `/` and `/about` as static, each **543 B** route size and **107 kB** first-load JavaScript, with **103 kB** shared JavaScript. These are build estimates, not measured Web Vitals or a before/after performance claim. Auth/account/student/teacher routes are dynamic. The supplementary probe covered `/auth/login`, `/auth/register`, `/account/sessions`, `/student/dashboard` and `/teacher/dashboard`. The configured origin is a synthetic metadata fixture only; sitemap entries and canonical/OG URLs are limited to `/` and `/about`, with no publication-domain selection implied.

## Production harness and remaining gates

Default Playwright mode still starts Next dev. To check an actual production server, build first, then set `PLAYWRIGHT_SERVER_MODE=production`. Build and browser commands must use the same `SITE_ORIGIN` and proxy target because Next prerenders metadata and discovery files and records rewrites during build.

```sh
API_PROXY_TARGET=http://127.0.0.1:3101 npm run build --prefix apps/web
PLAYWRIGHT_SERVER_MODE=production npm run test:browser --prefix apps/web
```

For a configured-origin fixture, set the same synthetic HTTPS `SITE_ORIGIN` explicitly for both build and test; it is metadata only and does not publish or contact that host. An unset-origin build is needed again before returning to unset-origin checks.

Broader accessibility checks, manual physical-device review, measured Web Vitals, field performance, social-image work, institutional wording/privacy/publication review, real domain/hosting setup and post-deployment discovery checks remain separate gates. The next independent implementation handoff includes attendance sorting and create-lecture/register accessibility. These changes do not establish indexing, rankings, answer citations, conformance, scale readiness or release readiness. No deployment, provider integration or Search Console action was performed.

Subsequent bounded social-image implementation and independent verification are recorded in [Public social preview](PUBLIC-SOCIAL-PREVIEW.md); the results above remain the historical public-page baseline.

Implementation references: [Next.js 15 route segment configuration](https://nextjs.org/docs/15/app/api-reference/file-conventions/route-segment-config) (`force-dynamic` renders per request; development does not cache), [Next.js 15 metadata](https://nextjs.org/docs/15/app/api-reference/functions/generate-metadata), [sitemap](https://nextjs.org/docs/15/app/api-reference/file-conventions/metadata/sitemap), [robots](https://nextjs.org/docs/15/app/api-reference/file-conventions/metadata/robots), and [ADR-011](../adr/011-public-discovery.md).
