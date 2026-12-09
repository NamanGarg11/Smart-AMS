# Source, dependency and asset provenance review

Project decision owner: Naman Garg. Contributor permission and publication
approval: **not supplied**. This inventory prepares review; it does not grant a
license or establish exclusive ownership. Changing a remote, author configuration
or Git history does not transfer copyright.

| Material | Evidence available in this checkout | Required confirmation |
| --- | --- | --- |
| Imported project baseline | The [inspection snapshot](BASELINE.md#repository-history-snapshot) records the original `realutkarshh/SIH-Project` remote, 14 original commits and a temporary private recovery path. Current local history starts with `233e2fe`, `chore: initialize project baseline` | Confirm the original team/contributors, applicable source license/notices and actual redistribution/rebranding permissions; verify durable retention of recovery evidence |
| Later application changes | Local Git commits and verification records | Preserve contributor records and any required attribution; do not add invented ownership claims |
| Direct and transitive npm dependencies | Separate API/web manifests and lockfiles pin resolution/integrity; installed package manifests may declare licenses | Review the exact release lockfiles, dependency LICENSE/NOTICE text and distribution obligations, including bundled/transitive components; missing metadata is unresolved |
| Icons, QR scanner and decoder | Imports and lockfiles identify Lucide, QR/scanner dependencies; browser tests document the decoder/WASM fixture | Check the corresponding distributed package and decoder notices rather than assuming the application's manifest license covers them |
| Public copy and social image | Public React components and `apps/web/src/app/social-preview/route.tsx`; generated image uses the framework's bundled rendering/font implementation | Approve product identity/copy and retain applicable bundled font/framework notices |
| Local public media | No file was listed under `apps/web/public` during this review; no independent media/font binary was found under `apps/web/src` | Recheck the exact release artifact and any assets later added or served by providers |
| Exports, student records and synthetic fixtures | Synthetic verification records are documented separately from production data | Academic/student data permission is distinct from source-code licensing; do not publish real records as demo data |

The API manifest's `ISC` field alone is not evidence that every imported source
file, asset or contributor is licensed for this project. Do not replace missing
permissions with a newly invented root license or erase required notices.

Before publication, the project owner should record a private evidence reference
for each contributor/source/asset, reviewer, permission/license, required notice,
approved use and date. Keep permission correspondence and original-history
recovery material private where appropriate. Then retain required notices in the
distributed artifact and link the approved decision in the release record.

Dependency review must be repeated after lockfile changes. A vulnerability audit
and a license/provenance review answer different questions; neither substitutes
for the other. See [ADR-012](adr/012-privacy-and-provenance.md) and
[release gates](RELEASE-GATES.md).
