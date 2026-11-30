# ADR-003: enforce types and contracts incrementally

Status: Incremental delivery in progress; full API and Phase 8 acceptance remain open.

Accountable owner: Feature engineer — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-30.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Keep frontend TypeScript strict. Convert backend feature slices to TypeScript after characterization tests, using a simple compiler/build setup compatible with the chosen Node runtime. Do not combine a whole-backend conversion with the first security fixes.

Write `docs/api/openapi.yaml` as the public wire-contract reference, including auth, request schemas, errors, pagination, and QR start/status/refresh DTO differences. Generate or validate frontend DTOs against this contract; keep MongoDB document types private. If shared runtime schemas are introduced, use one small contracts package and verify server/client dependency boundaries. Do not maintain handwritten schemas, generated schemas and a second competing DTO source indefinitely.

The bounded [typed planner policy](../verification/TYPED-PLANNER.md) and [public planner transport contract](../verification/PLANNER-CONTRACT.md) are delivered. Only `GET /api/attendance/planner` has canonical OpenAPI and generated type-only API/web declarations; auth/lecture/report/QR contracts and broader typed services remain open. Native Node strips the planner types without a loader or production compiler. No runtime schema package or workspace install is introduced.
