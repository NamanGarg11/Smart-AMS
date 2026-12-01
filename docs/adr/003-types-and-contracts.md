# ADR-003: enforce types and contracts incrementally

Status: Incremental delivery in progress; full API and Phase 8 acceptance remain open.

Accountable owner: Feature engineer — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-12-01.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Keep frontend TypeScript strict. Convert backend feature slices to TypeScript after characterization tests, using a simple compiler/build setup compatible with the chosen Node runtime. Do not combine a whole-backend conversion with the first security fixes.

Write `docs/api/openapi.yaml` as the public wire-contract reference, including auth, request schemas, errors, pagination, and QR start/status/refresh DTO differences. Generate or validate frontend DTOs against this contract; keep MongoDB document types private. If shared runtime schemas are introduced, use one small contracts package and verify server/client dependency boundaries. Do not maintain handwritten schemas, generated schemas and a second competing DTO source indefinitely.

The bounded [typed planner policy](../verification/TYPED-PLANNER.md) and public transport contracts for the [planner](../verification/PLANNER-CONTRACT.md), [eight auth/browser-session operations](../verification/AUTH-CONTRACTS.md), [four teacher QR operations](../verification/QR-CONTRACTS.md) and [six lecture operations](../verification/LECTURE-CONTRACTS.md) have canonical OpenAPI and generated type-only API/web declarations. The lecture slice passed independent API 275/275, web 14/14, contract/type/strict-lint checks, a fresh configured-origin production build and production Chromium 80/80, with both independent reviews clear. At that point, attendance/scanner, report and override contracts, broader backend TypeScript conversion and service extraction remained open; full Phase 8 remained open. Native Node strips the planner types without a loader or production compiler. No runtime schema package or workspace install is introduced.


The [four attendance report GET contracts](../verification/REPORT-CONTRACTS.md) add canonical student/teacher history, owner roster and weighted aggregate projections and query types, reusing generated transport aliases in existing Axios methods and UI state. Prior paths/components retain their parsed values. Focused HTTP/metadata/existing report checks passed 37/37, generation/contract drift and root API/web typecheck passed; Both independent reviews are clear after the historical null-status fix. Independent full API **294/294**, web units **14/14**, contract/schema drift, root API/web typecheck and zero-warning lint passed. A fresh configured-origin production build and all **83/83 production Chromium checks** passed, including the three legacy-field regressions, with no retries or failures. Final frozen-source integrity and owned-resource cleanup checks passed. Minimal legacy render guards handle optional/null marks, status and frozen identity. Runtime API behavior remains unchanged. Scanner/marking/correction/audit contracts, broader backend conversion/service extraction and full Phase 8 remain open.
