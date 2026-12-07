# Prior local observations and interpretation

This table records already documented observations; it is not a new sustained run and does not apply the new service-extraction source automatically.

| Recorded exercise | Fixture before load | Observation | Limit |
| --- | --- | --- | --- |
| [Final earlier full-volume burst](../verification/PHASE10-FULL-VOLUME.md#independent-verification-of-the-final-source) | 10,000 users /100,000 lectures /1,000,000 attendance rows |1,000/1,000 distinct scans durable, scan p95 38.06 ms; profile/attendance/lecture/display accepted p95 19.25/203.08/473.03/46.41 ms | Ten-second scan burst; one local Mongo member; not a 60-minute hold |
| [Earlier query investigation](../verification/STUDENT-LECTURE-QUERY.md) | Owned full-volume fixture | Student lecture p95 717.50 ms in one observation, later candidate comparisons/pass documented separately | Variability remains; one later pass does not erase earlier failure |
| [Full-volume logical recovery](../verification/FULL-VOLUME-RECOVERY.md) | Independently owned synthetic source/target | Native content/index equality and retained browser/replay checks documented there | Logical local copy; not provider PITR, managed failover or a production RTO/RPO |

The new executable profile and its exact offered-rate/journey definitions are in [SUSTAINED.md](SUSTAINED.md). A fixed 8-second smoke validates mechanics only. Record a new 60-minute run against the final code before making a sustained local claim; keep first-write/replay counts and injected-fault windows visible. `releaseCapacityProven` remains false for this topology even if every local latency/durability gate passes.

The institution's real-data/privacy approval, final deployment topology, managed database pressure/election behavior, gateway failover, provider backup/restore, capacity headroom and sizing/cost decisions remain separate release work. Synthetic local tooling changes none of those approvals.
