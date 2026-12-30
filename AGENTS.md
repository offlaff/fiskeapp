# Working on Fiskeapp

Read the relevant phase and product rules in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Treat that file as the roadmap. Check the actual code and package scripts before assuming a planned feature, document or tool exists. Keep changes within the requested scope and preserve unrelated work.

## Project workflows

Read the matching instructions when a task involves one of these workflows. Combine them for changes that cross boundaries.

| When working on | Guidance |
|---|---|
| Audience rules, location disclosure, media access, reports or roles | [Privacy](.agents/skills/fiskeapp-privacy/SKILL.md) |
| React screens, controls, mobile flows or accessibility | [UI](.agents/skills/fiskeapp-ui/SKILL.md) |
| MySQL schemas, Sequelize models, migrations or backfills | [Database](.agents/skills/fiskeapp-database/SKILL.md) |
| Regression coverage, test design or release verification | [Testing](.agents/skills/fiskeapp-testing/SKILL.md) |

## Architecture and compatibility

- Extend the existing Express, Sequelize and MySQL backend and the React, TypeScript, Vite and Leaflet frontend incrementally. Reuse existing services and components. Explain new dependencies and consequential architecture decisions.
- Keep HTTP parsing and response handling in routes, authorization and business rules in shared services, and database constraints in migrations. Return explicit response fields. Validate inputs and use bound database parameters.
- Keep new API routes under `/api/v1`. Preserve authorized legacy `/s/:site` behavior while it is supported. Check Vite routing and production routing separately. Keep React fallback handling out of API responses.
- Use Norwegian user-facing text consistent with the surrounding application. Use English for code identifiers and engineering documentation. Provide accessible mobile interactions.

## Safety and data ownership

- Start new personal records private. A group role applies only to that group. Enforce authorization server-side for reads, writes, downloads, exports and aggregate queries. Group removal affects the share, never the owner's journal.
- Keep journal entries, audience shares, formal fishing reports and abuse reports distinct. Ordinary group reports reach both review queues. Protect reporters and restrict sensitive cases.
- Avoid secrets, personal data, real report evidence and exact fishing locations in logs, screenshots, fixtures, commits and documentation. Use synthetic examples.
- Check the target environment before running the backend or tests that import it. Legacy startup may alter the configured database. Use an isolated test database and stub external deliveries. Never infer authorization for a production migration, deployment or external notification from a local development task.
- Use explicit, versioned migrations. Preserve existing records and a tested recovery path. Watch for automatic Fly deployment on pushes to main.

## Verification and handoff

Inspect the scripts in the relevant package. The frontend build command is `npm --prefix frontend run build`. Check the root test script before relying on it. Run applicable checks, including denied access and failure states, and state what remains unverified. A documentation-only change needs link and consistency checks.

Update the relevant plan or documentation when scope or behavior changes. Keep implementation boxes open until the plan's completion criteria are met. Record release evidence without private data. Distinguish proposed tools, pricing and legal assumptions from implemented behavior.
