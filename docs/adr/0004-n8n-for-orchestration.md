# 4. n8n for triggers and glue, code for rules

Date: 2026-12-13. Status: accepted.

## Context
Agencies want to edit automations without a developer. Money and idempotency rules need tests.

## Decision
- n8n (self-hosted, Postgres backend) owns triggers: intake form, monthly and weekly schedules, emails, the DLQ alert.
- The TypeScript API owns rules: billing math, invoice states, dedupe. n8n calls it over a documented OpenAPI contract with a role-scoped key.
- Workflows are generated from `n8n/gen.py`, checked by `scripts/validate-n8n.ts` and imported into a real n8n in CI.

## Consequences
- Editing a schedule or email is a no-code change; changing billing needs a PR with tests.
- n8n 2.x blocks `$env` in nodes by default; compose sets `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` so URLs stay out of workflow files.
- Source: [n8n CLI import](https://docs.n8n.io/hosting/cli-commands/).
