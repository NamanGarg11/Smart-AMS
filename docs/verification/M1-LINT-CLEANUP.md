# M1 frontend lint cleanup

Date: 2026-11-29. This bounded cleanup removes the remaining nine frontend warnings. It does not complete broader UI/accessibility or public-page acceptance.

## Delivered

Removed five unused icon imports and an unused dot-map index. DotPattern now applies its documented `x`/`y` offset props to dot coordinates instead of ignoring them; both default to zero and existing consumers retain their positions. The QR display uses Next Image with explicit 256×256 dimensions, unchanged alt text, and `unoptimized` direct data-URL rendering. The conditional explicitly checks the optional image string before rendering; image expiry, refresh serialization and Stop behavior are unchanged.

`npm run lint` now runs ESLint with `--max-warnings=0`, so the existing local/CI command fails on new warnings. No ESLint rules were disabled and no type/build failure was ignored. Scripts-only manifest changes do not alter the dependency lockfile.

## Verification

The first typecheck caught Next Image's required `src` type while the DTO permits a missing QR image. The explicit render condition resolves that type error while preserving the existing no-image fallback.

Final local checks on Node 22.23.5/npm 12.2.3: typecheck, strict lint, production build, **11 frontend unit tests and all 55 Chromium checks passed**. ESLint reports zero warnings and zero errors. The build reported no lint warnings; browser checks include QR display expiry/status/retries, synthetic camera/manual scans and real session integration. Independent review found no actionable issues. Documentation links (221), staged-content/ignored-file checks, lockfile dependency consistency and whitespace checks passed. Backend source did not change, so the preceding 154-test backend success was not rerun. Hosted CI, physical devices and production deployment were not run.

## Limits

Physical-camera/device, reduced-motion, broader accessibility, truthful public copy, capacity and deployment acceptance remain open. No backend source, dependency versions, schemas, real data or deployment changed. Reverting this cleanup must preserve the QR expiry/no-image safeguards and re-evaluate the zero-warning gate rather than suppressing warnings silently.
