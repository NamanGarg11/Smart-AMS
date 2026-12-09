# Repository structure

The repository follows CPMS Platform's `apps/` convention, scaled to the two applications Smart AMS actually runs. Application lockfiles stay independent; root npm scripts forward commands to the appropriate application without introducing a second package manager or a shared dependency install.

Current state: 2026-12-09. See [implementation and acceptance status](IMPLEMENTATION-STATUS.md); dated structure/extraction records describe their original slices.

```text
.
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── app.js          # Express composition
│   │   │   ├── server.js       # Startup and graceful shutdown
│   │   │   ├── config/
│   │   │   ├── controllers/    # JavaScript HTTP adapters
│   │   │   ├── middleware/
│   │   │   ├── models/         # JavaScript schemas and private .d.ts bridges
│   │   │   ├── routes/
│   │   │   ├── services/       # Seven strictly checked native .ts use cases
│   │   │   ├── types/          # Private native records and service result types
│   │   │   └── utils/          # JS helpers plus typed planner/mark/email policy
│   │   ├── scripts/            # Audits, migrations, reconciliation, contract checks
│   │   ├── tests/              # Synthetic API fixtures and compile-only contracts
│   │   ├── .env.example
│   │   ├── package.json
│   │   └── package-lock.json
│   └── web/
│       ├── public/             # Referenced static assets
│       ├── src/
│       │   ├── app/            # Next.js routes and global styles
│       │   ├── components/     # Landing, layout, student, teacher, UI
│       │   ├── context/        # Browser authentication state
│       │   ├── lib/            # Shared transport and formatting
│       │   └── types/
│       ├── tests/              # Units, browser journeys, axe and production lab
│       ├── .env.example
│       ├── package.json
│       └── package-lock.json
├── packages/
│   └── contracts/              # Generated type-only public transport source
│       ├── README.md
│       └── src/api.d.ts
├── docs/                       # 27-operation OpenAPI, status, ADRs and evidence
├── .github/workflows/          # Audits, types, production browser/lab and artifacts
├── AGENTS.md                   # Contributor workflow
├── PLAN.md                     # Approved roadmap and remaining decisions
├── README.md
└── package.json                # Root command shortcuts
```

## Working conventions

- Start with [setup and checks](../README.md). Run `npm run setup` once from the root, then `npm run dev:api` and `npm run dev:web` in separate terminals. `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` and `npm run test:browser` also run from the root.
- Keep environment files in each application's root, alongside its `.env.example`. Forwarded npm commands run in that directory, so dotenv and Next.js retain their existing configuration lookup. Operational API commands run with `npm run <command> --prefix apps/api`.
- Keep runtime API code under `apps/api/src`; tests and maintenance commands must not become startup imports. Preserve route/policy boundaries. The seven native TypeScript services own attendance marking, corrections, reports/planner/audit reads, account/session use cases, lectures, QR access and teacher invitations; JavaScript controllers translate HTTP. [Typed service evidence](verification/TYPED-SERVICES.md) records the completed strict boundary. `src/types/internal.ts` and sibling model/helper `.d.ts` declarations are private API implementation contracts, not frontend or wire types. Remaining JavaScript schemas/controllers/helpers are intentional legacy boundaries.
- Keep Next.js route files under `apps/web/src/app`; reusable components belong to the corresponding existing component folder. Only add shared packages when two applications actually need them.
- `packages/contracts/src/api.d.ts` is tracked generated source shared by API and web through type-only imports. Its [canonical OpenAPI](api/openapi.yaml) covers all 27 existing business operations over 24 paths; use root `npm run contract:generate` and `npm run contract:check`. Never expose persistence records through that package. It has no runtime package, workspace registration or dependency install; application lockfiles remain independent.
- Generated builds, installed dependencies, browser traces, local database exports, private keys and local environment/configuration files are ignored centrally. Commit environment examples with placeholders only. Ignore rules do not sanitize arbitrary files: review staged content before every commit and keep real student data out of the repository.

## Path changes

`smart-attendance-backend/` is now `apps/api/`, with its runtime files under `src/`. `smart-attendance-frontend/` is now `apps/web/`. Both `test/` directories are now `tests/`. Existing routes, environment variable names and application package names are preserved. Update deployment working directories and any external scripts that refer to the previous paths before deploying.

Older verification records describe their original runs; source paths in those records have been normalized to the current tree where explicit. Their historical line numbers and test totals remain historical evidence.

The [organization verification record](verification/REPO-STRUCTURE.md) documents the cleanup and checks performed after moving the applications.
