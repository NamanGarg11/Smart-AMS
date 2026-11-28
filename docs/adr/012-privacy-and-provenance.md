# ADR-012: institutional privacy and contributor-rights checklist

Status: Approved — validation checklist only; legal conclusions unconfirmed.

Accountable owner: Institutional privacy/legal representative and project owner — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

**Open release gate:** a real institutional reviewer has been requested but not supplied. The project decision owner is Naman Garg (confirmed 2026-11-28), not an appointed institutional privacy representative. Do not treat an agent implementation or Git identity as acceptance of privacy/legal responsibility. Use synthetic data until the named reviewer and required approvals are recorded.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

This is an engineering and institutional review checklist, not a legal conclusion. No specific DPDP commencement date, rule number, educational exemption, notification deadline or retention period is settled by this document. The institution's counsel/privacy representative must confirm the current primary text, applicability and launch-date obligations before real student data or external model processing is enabled.

## Institution and counsel checklist

- [ ] Name the institution's accountable decision-maker and counsel/privacy reviewer; identify the entities controlling and processing student data.
- [ ] Confirm applicable Indian data-protection, education/academic-record, security and other obligations for the actual launch date. Record counsel's sources, effective dates, reasoning, approval and review date.
- [ ] Inventory each field, purpose and recipient: accounts, academic records, IP/user-agent or optional device signals, Stop evidence, audit records, imports/exports, backups and model prompts. Determine the appropriate processing basis separately for each purpose; attendance collection does not automatically authorize profiling or model training.
- [ ] Confirm student age range and any guardian-consent requirements or narrowly applicable educational exceptions. Do not infer a blanket exemption for the institution, vendor or AI analysis. Keep unapproved child profiling/device monitoring disabled.
- [ ] Approve understandable notices, evidence/versioning where consent is relied on, withdrawal and authenticated access/correction/erasure/grievance workflows. Confirm response deadlines and limits on deletion of legally retained academic records.
- [ ] Approve a purpose-specific retention matrix, legal holds, processor deletion and backup/restore handling. Confirm legally required security/processing records before choosing durations; do not promise universal immediate erasure or a universal short retention period.
- [ ] Review processor/model-provider contracts, data minimization, access/encryption, provider retention/training settings and any applicable transfer restrictions. Do not invent a universal hosting-locality rule.
- [ ] Approve a breach runbook with real named responders, preservation/escalation steps and counsel-confirmed notification recipients and clocks; rehearse it with synthetic data.
- [ ] Review rights/notice/incident implementation against the approved checklist before live rollout; engineering tests are evidence of behavior, not a certificate of legal compliance.

## Research leads for counsel validation

These links came from prior research on 2026-11-27. They have not been adopted here as counsel-confirmed obligations or a guarantee that the URLs/text are current. Counsel must retrieve/validate the official publication and any amendments at launch:

- [MeitY Act publication](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf).
- [MeitY commencement publication](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf).
- [MeitY Rules publication](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf).
- [MeitY corrigendum publication](https://www.meity.gov.in/static/uploads/2025/12/3c7ebbae0e5456f493f486e6845df86b.pdf).
- [MeitY later correction publication](https://www.meity.gov.in/static/uploads/2026/10/daf495a7b5798a3dfa72a944b51fc176.pdf).
- [MeitY/PIB update](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2336151&lang=1&reg=3).

## Contributor and publication checklist

- [ ] Inventory original contributors, source licenses/notices and third-party assets/dependencies.
- [ ] Record applicable redistribution/rebranding permissions or license compliance and required notices; a package license field alone does not establish rights to every source/asset.
- [ ] Preserve required attribution and private recovery evidence of the original team history. A fresh Git history does not transfer copyright or prove exclusive authorship.
- [ ] Obtain project-owner confirmation of contributor rights before public publication or an exclusive ownership claim.

Use synthetic fixtures while these gates are unresolved. Keep this checklist under a named institutional reviewer rather than leaving compliance ownership with the coding agent.
