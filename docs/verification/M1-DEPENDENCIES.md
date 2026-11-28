# M1 dependency remediation

Date: 2026-11-28. This bounded slice updates dependencies and adds an audit gate. Full M1, M3 and release acceptance remain open.

## Changes

Both applications retain their existing framework major versions. Backend direct dependency floors are express-validator 7.3.2, Mongoose 8.24.11 and uuid 13.0.2. Frontend floors are Axios 1.21.1, Swiper 12.2.0 and Zod 4.6.7; Next.js and eslint-config-next are pinned together at 15.5.29. Compatible affected transitive dependencies, including proxy-addr and the TypeScript ESLint tree, were updated in the lockfiles.

Next.js 15.5.29 still pins PostCSS 8.4.31. A scoped `next` → `postcss: ^8.5.34` npm override replaces that vulnerable copy without changing the framework major. Remove this override only after the selected Next release depends on a patched PostCSS version and both audits/builds still pass. Sources: [Next security release](https://github.com/vercel/next.js/releases/tag/v15.5.29), [Mongoose security fixes](https://github.com/Automattic/mongoose/releases/tag/8.24.7), [PostCSS advisory](https://github.com/advisories/GHSA-r28c-9q8g-f849) and [PostCSS release](https://github.com/postcss/postcss/releases/tag/8.5.34).

CI now runs `npm audit --audit-level=high` after each application's clean install. It fails on high/critical findings; moderate findings still appear in the output. This is a registry advisory check, not proof that all security defects have been discovered.

## Verification

Local environment: Node 22.23.5, npm 12.2.3. Full dependency audits include development dependencies.

| Application | Before: moderate / high / critical | After |
| --- | --- | --- |
| Backend | 3 / 7 / 2 (12 total) | 0 findings |
| Frontend | 3 / 13 / 3 (19 total) | 0 findings |

`npm ci` and `npm audit --json` succeeded in both directories with the updated lockfiles. Frontend `npm ls --all` confirmed a consistent dependency tree. npm initially retained the old nested PostCSS after the override was added; removing only that stale package/lock entry and resolving again applied the override. The subsequent clean install and audit verify the resulting lockfile independently of that local repair.

After clean installs, the backend suite passed 112 tests; frontend typecheck, 3 unit tests and production build passed. All 20 Chromium checks passed, including the real Next → Express → disposable MongoDB cookie-session flow. ESLint retained 22 warnings and no errors. Independent review found no actionable manifest/lockfile/CI issues and independently confirmed both dependency trees with `npm ls --all`. Local documentation links and `git diff --check` passed. Hosted CI has not run.

## Remaining work and rollback

The dependency audit is a dated snapshot. Existing deprecation notices and nonblocking lint warnings are separate maintenance work; no warning or lint rule was suppressed. This slice does not change QR policy, authentication contracts, schemas or index requirements. No live database or production deployment was touched.

Rollback application manifests and lockfiles together, run `npm ci`, and rerun verification. Returning to the preceding vulnerable dependencies is unsuitable as a lasting release fix. Broader API limits/deadlines, QR/browser reliability, accessibility, capacity/recovery evidence and institutional approvals remain open in the [execution plan](../EXECUTION.md).
