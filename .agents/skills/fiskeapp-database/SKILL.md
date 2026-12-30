---
name: fiskeapp-database
description: Plan, implement or review Fiskeapp Sequelize and MySQL schema changes, migrations, data backfills and Kvæstad reconciliation.
---

# Change stored data safely

Read Phases 0C and 5 of [the plan](../../../IMPLEMENTATION_PLAN.md). Inspect `db.js`, model associations, startup code, migration history and affected readers and writers.

1. Confirm an isolated target before testing. Check for automatic schema changes before importing the app. If the target cannot be identified, continue with static design and report untested steps. Never print credentials.
2. Compare actual constraints with model declarations. Specify keys, nullable legacy fields, units, dates, uniqueness, indexes and deletion rules. Check map and group queries with realistic synthetic volumes. Enforce membership uniqueness in the database.
3. Prefer additive migrations, compatible readers and writers, repeatable backfill, verification and separate cleanup. Use source IDs, checkpoints and exception records. Plan concurrency, pauses and restart behavior. Account for implicit commits in MySQL schema operations.
4. Rehearse on empty and populated disposable databases. Run the backfill twice and resume after interruption. Compare counts, ownership, audience, media references and precision by site. Demonstrate recovery before proposing cutover.

## Legacy mapping

Preserve vald slugs and scope existing administrators to their groups. Resolve identity conflicts explicitly. Send missing owners to restricted reconciliation. Never infer ownership from fisher names. Preserve date-only values. Published pins retain their verified site audience. Investigate unpublished states before mapping. Neither implies a new global share.

Document migration order, compatibility, reconciliation, stop conditions and recovery. Distinguish rollback before writes resume from recovery that must preserve newer writes. A plan alone grants no permission to migrate live data.
