# Owned student report diagnostic

Run from the repository root:

```sh
node --max-old-space-size=384 apps/api/scripts/performance/student-report-runner.js
```

This diagnostic accepts no arguments. It creates its own synthetic baseline database (10,000 users, 100,000 lectures and 1,000,000 attendances), using the existing cached MongoDB binary and owned fixture cleanup. It keeps the ten-minute cancellation timer and SIGINT/SIGTERM handling. Run it separately from other database performance checks.

The runner prints a new `/tmp/sih-student-report-*/report.json` artifact path and aggregate phase updates. Every invocation creates a private directory with mode `0700` and exclusively opens a new report with mode `0600`. Checkpoints truncate, write from position zero, and sync the same open descriptor. They never reopen a supplied or historical pathname. Arguments are refused before database imports, fixture creation, or artifact creation; raw error details, connection strings and session credentials are not printed.

Native original-pipeline and current-pipeline measurements use the same newly owned fixture. The runner does not read previous private artifacts. Historical HTTP measurements belong in the separately recorded verification evidence, including their artifact hash and comparison limitations.

The HTTP calibration remains 1,000 student requests over five seconds (200 requests/second), capped at 64 in flight. This short calibration does not prove sustained acceptance. Cleanup attempts runtime shutdown, Mongoose disconnection and owned database shutdown independently; a failed cleanup is recorded as incomplete.

It then creates twenty owned QR sessions and runs a fixed thirty-second mixed
calibration with 1,000 student identities: 196 student + 4 teacher RPS, 64/8
in-flight caps, real profile/report/lecture/scan/display requests, unchanged
signed-slot/session deadlines and no injected fault. Per-route planned offers,
drops, honest expiry and first-scan durable reconciliation remain visible.
Only owned synthetic attendance is written. This short mix is not the full
hour/clean fifteen-minute acceptance profile. See [lecture CPU evidence](../verification/LECTURE-READ-CPU.md).

The current HTTP implementation uses sequential snapshot reads (MongoDB 5.0+
required), explicitly overriding any URI read-concern default. Individual native
pipeline timings measure query work, not the full snapshot-session overhead.
See [results and consistency regression](../verification/STUDENT-REPORT-QUERY.md)
for retained failed/stress observations and same-fixture oracle limits.

The small file-handling and refusal checks do not start a database:

```sh
node apps/api/tests/student-report-runner.test.js
```
