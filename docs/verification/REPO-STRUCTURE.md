# Repository organization

Date: 2026-11-29. This is a bounded repository organization and unused-scaffolding cleanup, following the local CPMS Platform `apps/` convention. Full modernization milestones and release gates remain open.

## Delivered

- Moved the applications to `apps/api` and `apps/web`; moved API runtime files to `src/` and both test suites to `tests/`. All 31 API runtime JavaScript files are byte-for-byte unchanged from the previous commit.
- Kept independent application lockfiles and added root npm shortcuts for setup, development and checks. Updated API operational-script imports, lifecycle process launch, Playwright's real API fixture, CI working directories/cache lockfile paths and current documentation references.
- Grouped Footer with layout components and normalized the landing Navbar filename. Existing application routes and policies are preserved.
- Removed 46 frontend component/helper files unreachable from route and test imports, five unused starter SVGs, an unused dashboard image and the duplicate Next.js template README. Removed 38 unused direct frontend dependencies and the unused confetti type package; retained QR-code generation as a browser-test dev dependency. The frontend lockfile has 151 fewer package entries, with no retained package version changes.
- Consolidated application ignore rules at the root and excluded local keys, environment files, dependency/build directories, browser artifacts, editor configuration and local database export/backup directories. Environment examples remain tracked. No local environment files, private keys, database exports or generated artifacts are included in this slice.

See [structure and deployment path changes](../STRUCTURE.md). External deployment configuration must use the new application working directories before deployment; no deployment or live-data operation was performed.

## Verification

Fresh local checks used Node 22.23.5 and npm 12.2.3, from the repository root unless otherwise noted:

| Check | Result |
| --- | --- |
| `npm run setup` | Both applications installed successfully from their lockfiles |
| `npm test` | 122 API tests and 11 frontend unit tests passed; no failures, cancellations or skips |
| `npm run typecheck` | Passed |
| `npm run lint` | Passed with the same 9 existing warnings and no errors |
| `npm run build` | Production build passed |
| `npm run test:browser` | All 55 Chromium checks passed, including real Next → Express → disposable MongoDB cookie-session integration |
| `npm audit --json` in each application | Zero vulnerabilities in both applications |
| Relative imports / application lockfile consistency | All 98 API relative imports resolved; both manifest dependency maps match their lockfiles |
| Local Markdown links | Passed after documentation updates |
| Git checks | Staged whitespace, ignored-file, disallowed-path and credential-pattern checks passed |
| Independent read-only review | No actionable findings |

The API and browser fixtures used disposable synthetic MongoDB data. Browser traces, build output and installed dependencies stayed ignored. Git checks include manual review of changed paths and staged content; ignore rules are a guard, not a substitute for reviewing future files. Hosted CI was updated but was not executed as part of this local commit.

## Remaining work and rollback

This organization does not implement the later domain/service extraction, backend TypeScript conversion, capacity tests, institutional approvals or production rollout. Existing roadmap items remain open. Roll back this slice as a whole, including application paths, imports, package scripts, CI and lockfiles; keep local configuration outside commits and update external deployment working directories consistently.
