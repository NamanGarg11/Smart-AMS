# ADR-003: enforce types and contracts incrementally

Status: Proposed.

Accountable owner: Feature engineer — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Keep frontend TypeScript strict. Convert backend feature slices to TypeScript after characterization tests, using a simple compiler/build setup compatible with the chosen Node runtime. Do not combine a whole-backend conversion with the first security fixes.

Write `docs/api/openapi.yaml` as the public wire-contract reference, including auth, request schemas, errors, pagination, and QR start/status/refresh DTO differences. Generate or validate frontend DTOs against this contract; keep MongoDB document types private. If shared runtime schemas are introduced, use one small contracts package and verify server/client dependency boundaries. Do not maintain handwritten schemas, generated schemas and a second competing DTO source indefinitely.
