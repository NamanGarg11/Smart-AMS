# Public transport types

`src/api.d.ts` is generated from [`docs/api/openapi.yaml`](../../docs/api/openapi.yaml)
with the API's exact development dependency `openapi-typescript`. It currently covers
**only `GET /api/attendance/planner`**, not the complete API or MongoDB documents.

From the repository root:

```sh
npm run contract:generate
npm run contract:check
```

Edit the OpenAPI source, regenerate and commit both files together. Never hand-edit
the declaration file or add a competing forecast DTO. `contract:check` compiles the
canonical JSON Schemas with development-only Ajv, then uses the generator's native
`--check` to reject drift without rewriting the artifact. Backend CI runs it after
`npm ci`.

Consumers use type-only relative imports of `components`/`operations`; Node strips
them and Next compiles them away. This folder has no runtime code, package install,
workspace registration or framework dependency. API installation remains separate
from web installation. Production installs do not need generation tools.
