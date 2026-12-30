---
name: fiskeapp-testing
description: Select, write and run Fiskeapp regression tests or verify phase exits across Express, MySQL, React, Leaflet and legacy vald routes.
---

# Verify affected behavior

Use [the plan](../../../IMPLEMENTATION_PLAN.md) for the relevant exit check. Inspect both package manifests and existing suites. The root test script may still be a placeholder. Distinguish unavailable checks from passing tests.

Before starting Express or importing it in tests, verify database isolation and check for automatic schema changes. Use synthetic identities and media. Stub real uploads, email, billing and notification deliveries.

Choose checks covering the change and the boundaries it crosses.

| Change | Observable checks |
|---|---|
| Permission or API | Verify allowed and denied operations, returned fields and absence of unauthorized side effects. Repeat against retained site endpoints. |
| Map or media | Test allowed, denied, slow and inaccurate location, manual override, missing coordinates, direct image access and thumbnail expiry. |
| Sharing or moderation | Use owner, friend, club admin and outsider. Check precision, revocation, one photo in a multi-image post, independent queues and staff review after local dismissal. |
| Schema | Run against disposable MySQL with legacy fixtures. Compare records, retry the backfill and verify recovery. |
| React | Run `npm --prefix frontend run build` from the root. Exercise mobile and desktop flows including keyboard, errors and retry. |
| Routing or release | Compare Vite and the built app for API paths, nested refreshes, missing routes and Kvæstad links. Verify a failed check prevents promotion in a safe test environment. |

For bug fixes, reproduce the failure when feasible, then rerun the targeted test and relevant regressions. For documentation, check links and instructions without launching services. Report commands, results, limits and remaining manual checks. A build alone cannot verify user behavior.
