# cross-spawn dependency patch verification

Date: 2026-12-01. Bounded dependency repair following frontend CI run
`46582044508` on `82abd2a2d85b65d7d9b4d87e597a65fbc8c73b77`: the backend job
passed, while the frontend job failed its unchanged `npm audit --audit-level=high`
gate. Application behavior and Phase 8 acceptance are outside this slice.

## Advisory and dependency scope

[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
affects cross-spawn 7.0.0 through 7.0.6; the 7.x fix starts at 7.1.0. The
[maintainer advisory](https://github.com/moxystudio/node-cross-spawn/security/advisories/GHSA-ghv9-86vm-4v8m)
describes Windows command injection when untrusted arguments reach batch files
through `cmd.exe`. It does not affect other platforms. npm's audit feed reported
this advisory as critical; the maintainer page labels it high. Both exceed the
repository's high-severity audit threshold.

The installed dependency path was development-only
`eslint@9.35.0 -> cross-spawn@7.0.6`, with ESLint already allowing `^7.0.6`.
This is a lint-tool dependency exposure; this verification does not demonstrate
remote exploitation of the attendance application or a reachable Windows command
injection path in its runtime.

`npm update cross-spawn --package-lock-only --ignore-scripts` resolves the existing
range to **7.1.2**. The only changed package entry is
`apps/web/package-lock.json`'s `node_modules/cross-spawn`: version, registry URL,
integrity and npm-provided MIT license metadata. Registry metadata confirms the
same `path-key ^3.1.0`, `shebang-command ^2.0.0`, `which ^2.0.1` requirements and
Node `>= 8` engine. No direct dependency or override was added. The web manifest,
API manifest and API lock remain byte-identical to the source commit. Audit/CI
policy and source code are unchanged by this repair.

## Builder RED/GREEN evidence

Node `v22.23.5`, npm `12.2.3`, Linux. Private raw logs are outside the repository
under `/tmp/sih-cross-spawn-Ycek4h` (directory 0700, files 0600).

| Check | Result |
| --- | --- |
| Original web `npm audit --audit-level=high --json` | Exit 1; exactly one critical advisory, cross-spawn; 0 high/moderate/low |
| `npm view cross-spawn@7.1.2 version dist dependencies engines --json` | Registry version, tarball and integrity match the final lock entry; dependency/engine requirements unchanged |
| Targeted lock-only npm update | Exit 0; one package entry changed |
| Web `npm audit --package-lock-only --audit-level=high --json` | Exit 0; 0 vulnerabilities at every severity |
| Parsed lock comparison against source commit | Only `node_modules/cross-spawn` changed; manifests/API lock unchanged |
| `git diff --check -- apps/web/package-lock.json` | Exit 0 |

The lock-only GREEN checks registry advisory metadata for the proposed dependency
graph. It does not validate an installed dependency tree, tarball execution,
compilation, lint behavior or browser behavior. No clean install or application
build was run in the shared workspace; independent checks below used isolated
committed source.

## Independent verification

The verifier exported committed source
`82abd2a2d85b65d7d9b4d87e597a65fbc8c73b77` to
`/tmp/sih-cross-spawn-verify-source-k5zwjod0` and overlaid only the patched web
lock. Snapshot comparison confirmed one changed file and one changed package,
excluding unfinished report-contract edits. Private logs and command exit codes
are under `/tmp/sih-cross-spawn-verify-evidence-bn5ojvhz` (directory 0700, files
0600), using Node `v22.23.5` and npm `12.2.3`.

Build/browser environment: `SITE_ORIGIN=https://attendance.example.edu`,
`API_PROXY_TARGET=http://127.0.0.1:3101`, `PLAYWRIGHT_SERVER_MODE=production` and
`NEXT_TELEMETRY_DISABLED=1`, on Linux.

| Independent check | Result |
| --- | --- |
| Clean `npm ci --prefix apps/api` and `npm ci --prefix apps/web` | Both exit 0 |
| API and web `npm audit --audit-level=high --json` after installation | Both exit 0; 0 vulnerabilities at every severity |
| Web installed-tree `npm ls cross-spawn --all --json` and `npm explain cross-spawn --json` | Both exit 0; installed version 7.1.2 through ESLint |
| `npm run contract:check` | Exit 0 |
| Root `npm run typecheck` covering API and web | Exit 0 |
| Root `npm run lint` enforcing zero warnings | Exit 0 |
| `npm run test:web` | 14/14 pass; no failures/skips |
| Fresh configured-origin `npm run build` | Exit 0; production compilation, type and lint checks passed |
| Production Chromium suite | 80/80 pass in 1.2 minutes |

Both independent reviews reported no actionable findings. The first browser
invocation stopped before tests because npm 12 rejected a reporter flag forwarded
through the root script (`EUNKNOWNCONFIG`). The corrected invocation runs the web
script directly; this tooling invocation error is not an application test failure.

After all checks, snapshot comparison still found only the patched web lock
changed. Its SHA-256 was
`072a9a3dd38e5a27921454370e4aa4b96cd0308917801ee82503a75cb87fe27a` before and after
verification. The verifier removed the isolated source directory, confirmed no
owned snapshot/MongoDB processes remained and found ports 3100/3101 clear. The
private `summary.json` SHA-256 is
`e1c52ee70a70aeedb37fa8d44d7e708e947b457b7bfee5c5e52f2d449fec3429`.

## Limits

The npm dependency graph contains exactly one installed/locked cross-spawn
package, version 7.1.2, development-only through ESLint. Next 15.5.29 also includes
an unchanged `next/dist/compiled/cross-spawn` module without a version field;
it is not a separately represented npm dependency and was not assessed or
patched by this lock update. These results do not establish removal of every
cross-spawn file copy or every Windows command-injection risk.

This is Linux dependency and functional regression evidence; the Windows advisory
exploit was not reproduced. Full API tests were not rerun because API sources and
lock were unchanged. The preceding lecture-contract slice's 275/275 API result
and the original CI run's passing backend job are separate historical evidence.
This record makes no passing CI rerun for the patched lock, deployment or full
milestone completion claim.
