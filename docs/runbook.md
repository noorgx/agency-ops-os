# Runbook

## First deploy
1. `cd deploy/terraform`, copy `terraform.tfvars.example` to `terraform.tfvars`, `export TF_VAR_hcloud_token=...`
2. `terraform init && terraform apply`. Point the two DNS names at `server_ipv4`.
3. Copy the repo to `/opt/agency-ops` on the VM, write `.env` from `.env.example` (secrets from the password manager, never from chat or email).
4. `docker compose up -d`. Then set real passwords for the `n8n` and `ops_readonly` roles: `docker compose exec postgres psql -U ops -c "ALTER ROLE n8n PASSWORD '...'"`.
5. Import workflows: `docker compose exec n8n n8n import:workflow --separate --input=/workflows`. Create the credentials named in each workflow (Ops API key, Airtable PAT, Gmail, Ops DB read only), then publish the workflows.
6. `npm run setup:airtable -- --dry`, check the plan, then run it without `--dry`.
7. Stripe: add a webhook endpoint `https://<api_domain>/v1/webhooks/stripe` for `invoice.finalized`, `invoice.paid`, `invoice.voided`, `invoice.marked_uncollectible`. Put the signing secret in `.env`.
8. Apps Script: `cd apps-script && node build.mjs && npx clasp push`, deploy as web app, set the script properties, run `installTriggers` once.

## Dead-letter queue
Alert email: "Dead-letter queue: <queue> has N new jobs".
1. Look: `SELECT id, data, output, created_on FROM pgboss.job WHERE name = '<queue>.dlq' ORDER BY created_on DESC LIMIT 20;`
2. Read `output` for the last error. Common causes: expired Airtable token (401), Stripe key revoked, a client without a Stripe customer.
3. Fix the cause, then re-queue: every handler is idempotent, so sending the same `data` again is safe. Use `POST /v1/invoice-runs` for invoices, or re-submit the intake form for onboarding.

## Rotate an API key
1. Add the new key next to the old one in `API_KEYS` (`automation:new,automation:old`), `docker compose up -d api`.
2. Update the n8n credential or the Apps Script property.
3. Remove the old key and restart `api`.

## Airtable rate limit (503 "upstream busy")
The API returns 503 with `Retry-After: 5` when more than 100 Airtable calls are waiting. Check `jobs_total{outcome="retry"}` and who is calling. A cold report cache with many clients is the usual cause; it clears within a minute.

## Backups
Hetzner daily server backups (7 kept) plus the data volume. Restore test: once a quarter, restore the volume to a new VM and run `docker compose up`.
