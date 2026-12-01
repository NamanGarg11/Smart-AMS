# ADR-003: enforce types and contracts incrementally

Status: Incremental delivery in progress; full API and Phase 8 acceptance remain open.

Accountable owner: Feature engineer — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-12-01.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Keep frontend TypeScript strict. Convert backend feature slices to TypeScript after characterization tests, using a simple compiler/build setup compatible with the chosen Node runtime. Do not combine a whole-backend conversion with the first security fixes.

Write `docs/api/openapi.yaml` as the public wire-contract reference, including auth, request schemas, errors, pagination, and QR start/status/refresh DTO differences. Generate or validate frontend DTOs against this contract; keep MongoDB document types private. If shared runtime schemas are introduced, use one small contracts package and verify server/client dependency boundaries. Do not maintain handwritten schemas, generated schemas and a second competing DTO source indefinitely.

The bounded [typed planner policy](../verification/TYPED-PLANNER.md) and public transport contracts for the [planner](../verification/PLANNER-CONTRACT.md), [eight auth/browser-session operations](../verification/AUTH-CONTRACTS.md), [four teacher QR operations](../verification/QR-CONTRACTS.md) and [six lecture operations](../verification/LECTURE-CONTRACTS.md) have canonical OpenAPI and generated type-only API/web declarations. The lecture slice passed independent API 275/275, web 14/14, contract/type/strict-lint checks, a fresh configured-origin production build and production Chromium 80/80, with both independent reviews clear. Attendance/scanner, report and override contracts, broader backend TypeScript conversion and service extraction remain open; full Phase 8 remains open. Native Node strips the planner types without a loader or production compiler. No runtime schema package or workspace install is introduced.
