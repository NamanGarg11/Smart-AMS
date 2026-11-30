# Typed attendance planner policy

Date: 2026-11-30. Bounded Phase 8 slice; [ADR-003](../adr/003-types-and-contracts.md) and [execution sequence](../EXECUTION.md). Full Phase 8, broader backend conversion, typed transport DTOs and OpenAPI remain open.

## Scope and preserved behavior

The pure attendance planner now lives in `apps/api/src/utils/attendancePlanner.ts`, exporting `AttendancePlannerInput`, `AttendanceForecast` and `AttendanceForecastStatus`. Its controller and runtime tests import the `.ts` file directly. It is an internal repository module; no JavaScript facade or generated output is needed.

Historical attended/total counts are numbers in the static input contract; target and optional scenario values remain unknown until the existing runtime validation checks them. JavaScript callers still receive the same invalid-input errors. The explicit mutable forecast annotation preserves nullable counts/scenario, the literal `forecastOnly: true` and the five existing status values. BigInt arithmetic, validation, error text/status, runtime coercion behavior and HTTP response mapping are unchanged.

Only the policy and a compile-only contract fixture are included in the strict API `tsconfig.json`. Controllers, report queries, models and other JavaScript modules are not type checked by this slice. No frontend DTO, database schema, public wire format or environment file changed.

## Runtime and static checking

[Node 22.23 documentation](https://nodejs.org/download/release/v22.23.0/docs/api/typescript.html) records default type stripping from 22.18.0. Native execution does not type check or read `tsconfig.json`. Imports require extensions and type-only imports require `type`; enums, parameter properties, runtime namespaces and import aliases need transformations and are excluded here. Path aliases and generated JavaScript are unnecessary.

The package engine range is `^22.18.0 || >=24.0.0`, excluding older 22.x and the intervening 23.x line. [Node 24.0 documentation](https://nodejs.org/download/release/v24.0.0/docs/api/typescript.html) confirms default erasable-syntax execution there. Local verification used Node 22.23.5/npm 12.2.3; both CI jobs retain their existing Node 22.23.5 pin. Node 24 was not locally exercised.

TypeScript 5.9.2 is an exact development dependency, matching the frontend lockfile's compiler version. The focused config uses strict checking, no emit, ES2022/NodeNext, explicit `.ts` imports, `erasableSyntaxOnly` and `verbatimModuleSyntax`. API `npm run typecheck` runs `tsc --noEmit`; root `npm run typecheck` runs API then frontend. Backend CI checks types immediately after installation. Nodemon watches `js,ts,json` so policy edits restart the development server. Runtime execution needs no TypeScript dependency, loader or API build.

## Verification

Before conversion, the existing planner/report/override tests plus added characterization cases passed **36/36** against the JavaScript implementation. New cases cover missing/non-string/array targets and scenarios, invalid JavaScript history, repeated HTTP query values, omitted scenarios and existing validation-error/HTTP mapping. This was a refactor of already passing behavior, not an invented failing behavior test.

After conversion, the same focused suites passed **36/36**, with test files run serially:

```sh
node --test --test-concurrency=1 apps/api/tests/planner.test.js apps/api/tests/reports.test.js apps/api/tests/overrides.test.js
npm run typecheck --prefix apps/api
npm run typecheck
npm audit --audit-level=high --prefix apps/api
node --input-type=module -e "import { planAttendance } from './apps/api/src/utils/attendancePlanner.ts'; console.log(JSON.stringify(planAttendance({ attended: 7, total: 10, targetPercent: '75', remainingClasses: '1' })));"
```

Both type checks passed. The API audit found **zero vulnerabilities** after the compiler/lockfile change. The native import ran without type-stripping flags and returned `below_target`, recovery 2 and scenario reachability false for 7/10 at 75% with one hypothetical class. Runtime suites also imported the converted controller chain.

A before/after inventory around a fresh API type check confirmed no JavaScript, declaration, source-map or build-info files appeared under API source/tests; the former planner `.js` file remains absent. Running `node node_modules/nodemon/bin/nodemon.js --dump src/server.js` from `apps/api` confirmed `js,ts,json` extensions and the existing `node src/server.js` command, without starting the server.

The type-only fixture checks the function's result contract, literal forecast marker, nullable counts/scenario and unknown raw inputs; expected compiler errors reject string historical counts and unsupported statuses. A temporary additional assertion incorrectly requiring the forecast marker to equal `false` caused `TS2344` and compiler exit **2**. The fixture was restored immediately; the subsequent root type check passed. No negative probe is left in the tree, and the fixture has no executable test code.

Independent final verification used a clean API `npm ci` and API audit (**zero vulnerabilities**), followed by root `npm test` (**API 180/180, web 13/13**), root `npm run typecheck` (**API then web, exit 0**) and root `npm run lint` (**zero warnings, exit 0**). Independent code review and source audit found no remaining issues; the documentation's pending verification reference was replaced with these observed results.

An owned temporary production installation ran `npm ci --omit=dev --ignore-scripts` and confirmed that no TypeScript package/compiler or environment files were present. Native Node 22.23.5 imports of the planner, attendance controller and application passed, returning the expected forecast and leaving the database disconnected (`readyState: 0`). The temporary directory was removed after the check.

The full production Chromium suite passed **79/79 in 50.8 seconds** through the local proxy on port 3101, using the unchanged, previously validated web production build. This backend-only slice did not rebuild the web application. A 204-file source hash inventory remained unchanged through independent verification, and verification teardown completed. Local logs are `/tmp/sih-typed-final-{api-ci,api-audit,tests,typecheck,lint,production-smoke,browser}.log`; these temporary logs are not committed artifacts. No live database, student records, environment changes or deployment were used.

## Rollback and remaining work

Revert this bounded slice together: restore the JavaScript planner and its two import extensions, remove the focused API compiler/config/fixture and associated CI/root scripts, and restore lockfile/engine/watch documentation. There is no data migration or stored-state rollback. Keep the existing arithmetic, authorization and runtime validation tests.

Later slices must expand static checking deliberately into services/controllers and transport contracts, then define OpenAPI/frontend DTO ownership. The native runtime constraint must be retained or replaced by an explicitly verified compilation strategy. Institutional/privacy, deployed-runtime and full milestone acceptance gates remain separate.
