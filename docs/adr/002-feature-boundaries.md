# ADR-002: organize by feature with a small shared layer

Status: Proposed.

Accountable owner: Technical lead — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Proposed incremental backend destination:

```text
smart-attendance-backend/
  src/
    app.ts                      # middleware/router composition; no listen()
    server.ts                   # validated config, await DB, HTTP lifecycle
    config/                     # environment and database configuration
    modules/
      auth/                     # routes, validation, service, model
      lectures/                 # routes, policy, service, model, queries
      qr/                       # routes, policy, lifecycle/token service, model
      attendance/               # routes, service, model, history queries
      reports/                  # scoped aggregate queries and DTO mapping
    shared/                     # HTTP errors, request context, logger, clock
  tests/                        # domain, API and replica-set integration
```

Proposed frontend destination inside the existing `src`:

```text
app/                            # existing URLs; thin route shells and role layouts
features/{auth,lectures,qr,attendance}/
                                # feature components, hooks, forms, API adapters
components/{ui,layout,landing}/  # reusable presentation and current marketing UI
lib/                            # transport, notifications, dates, route constants
types/                          # public DTO imports/types; no model internals
```

Backend routes/controllers translate HTTP, validators check untrusted input, services own use cases/authorization/lifecycle, and models plus focused query functions own persistence. Reports read data without mutating attendance. Domain services do not depend on Express request/response objects.

Use focused functions and existing Mongoose models. Do not create generic repositories, dependency-injection containers, or interfaces with one implementation solely to satisfy a folder diagram. An outbox/worker is conditional on real consumers in [ADR-008](008-conditional-events.md), not part of the baseline or a universal event bus. Cross-feature calls go through explicit service/query functions; remove model export barrels if they introduce circular imports. Add a focused sessions module at auth cutover; create worker/outbox modules only if their evidence gate passes.
