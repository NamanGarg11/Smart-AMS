# ADR-014: WCAG accessibility and controlled rollout

Status: Proposed.

Accountable owner: Frontend/accessibility lead — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Target [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) for actual workflows: keyboard/focus, associated labels/errors, programmatic status, contrast/reflow, target size, reduced motion and accessible authentication/paste/password-manager support. Avoid screen-reader announcements every countdown tick. Evaluate timed QR requirements and provide a usable audited teacher-assisted alternative; security timing cannot simply be ignored, and an automated scanner score is not conformance evidence.

Use small server-authoritative feature flags for session cutover, HMAC token version/grace, manual overrides, optional cache and each AI feature. Record flag owner, default, cohort, metric, rollback and removal date. Server flags enforce eligibility; client hiding is presentation only. Canary on synthetic/staff test cohorts, then selected lectures; monitor honest rejection, duplicate rate, latency, auth failure and correction rate. Do not downgrade auth, disable CSRF or resurrect legacy JWTs via a rollback flag. Avoid competing scan algorithms within one session: pin the protocol/policy version at session start. No paid flag service is required initially.
