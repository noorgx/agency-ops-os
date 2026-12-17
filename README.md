# Agency Ops OS: back office for a small agency on Airtable, Notion and Google Sheets

Showcase project. Client onboarding, time to Stripe invoice, weekly client reports and a client portal. Data in tests and load runs is synthetic.

- **Onboarding:** n8n intake form creates the Airtable client and projects, a Stripe customer, a Notion page and a welcome email.
- **Invoicing:** one Stripe draft invoice per client from billable Airtable hours, exactly once.
- **Weekly report:** per client Google Sheets tab, PDF and email; team utilization tab with chart.
- **Portal:** Softr login with own projects, hours, invoices and pay link.
- **Ops:** 283 req/s steady state, 0 errors; hourly dead-letter alert by email.

![Ops dashboard under load: req/s per route, p95, webhooks, 99% report cache hits](docs/screenshots/06-grafana.png)

## Results

| What | Result |
|---|---|
| Unit + contract tests | **61** passing |
| Integration (Postgres, pg-boss, stripe-mock, fake Airtable and Notion) | **7** flows passing, incl. a 429 retry, duplicate webhook, repeat invoice run |
| Load, steady state, 60 s | **283 req/s**, 18,082 requests, 0 errors |
| Weekly report (cache warm) | p50 **0.6 ms**, p95 0.9 ms, p99 1.2 ms |
| Stripe webhook (verify, inbox, enqueue) | p50 **6.5 ms**, p95 117 ms, p99 182 ms |
| Cold report, 5,000 time entries | **10.6 s** (51 Airtable pages at 5 req/s), then shared by all reports for 60 s |
| Hosting | Hetzner cx22 VM, about **5 EUR a month**, SaaS plans extra |

Load runs: laptop, Docker Desktop, fake Airtable with 150 ms latency per call. Script: [loadtest/k6.js](loadtest/k6.js).

## What testing found

Not kept as a findings log. The integration suite covers a 429 retry, a duplicate webhook and a repeat invoice run (see Results).

## How it works

| Flow | Trigger | Result |
|---|---|---|
| Onboarding | n8n intake form | Airtable client + projects, Stripe customer, Notion page with checklist, welcome email |
| Invoicing | 1st of month, 06:00 UTC | One Stripe draft invoice per client from billable Airtable hours, entries marked billed |
| Payments | Stripe webhook | Invoice state in Airtable follows Stripe (open, paid, void) |
| Weekly report | Monday 07:00 UTC | Per client: Google Sheets tab, PDF, email; team utilization tab with chart |
| Portal | Client login (Softr) | Own projects, hours, invoices, pay link |
| Ops | Hourly | Email when jobs land in a dead-letter queue |

Design:
- Hexagonal: `domain/` (pure rules), `app/` (use cases + ports), `adapters/`, `http/`. ESLint blocks framework imports in the domain.
- Contract first: [openapi/openapi.yaml](openapi/openapi.yaml), zod DTOs, RFC 9457 errors, contract tests check every route and response.
- Exactly-once invoices: invoice key + Stripe idempotency keys + metadata lookup; safe to retry at any step ([ADR 3](docs/adr/0003-exactly-once-invoicing.md)).
- Queue: 5 retries, exponential backoff with jitter, dead-letter queues, poison messages rejected ([ADR 2](docs/adr/0002-pg-boss-queue.md)).
- Webhooks: signature check, Postgres inbox dedupe, then queue.
- Airtable client: 5 req/s token bucket, retry on 429/5xx, circuit breaker, 10 s timeouts, bulkhead with fast 503.
- Cache-aside with stampede guard; reports carry ETag and `Cache-Control`.
- Auth: role-scoped API keys (automation, reporter), constant-time compare, rate limit per IP.
- Observability: Prometheus metrics, Grafana dashboard, SLO alerts, request ids in logs, OTel traces.

Stack:
- **Ops API + workers:** Node 22, TypeScript, Fastify 5, zod, pg-boss 12 on Postgres 17
- **Automations:** n8n 2.x (self-hosted, 4 workflows as code)
- **Google:** Apps Script (TypeScript, esbuild, clasp), Sheets, Gmail
- **SaaS:** Airtable (base schema as code), Notion API 2025-09-03, Stripe, Softr
- **Ops:** Docker Compose, Terraform (Hetzner), Caddy, Prometheus, Grafana, OpenTelemetry
- **Tests:** Vitest, Testcontainers, stripe-mock, k6

Repo map:

| Path | What |
|---|---|
| `src/` | API, workers, adapters |
| `openapi/` | API contract |
| `schema/airtable-base.json` | Airtable tables and fields |
| `n8n/` | Workflow generator and the 4 workflows |
| `apps-script/` | Sheets report, PDF, utilization chart |
| `portal/softr.md` | Portal pages, groups, filters |
| `deploy/` | Terraform, Prometheus, Grafana, Postgres init |
| `docs/adr/` | Decisions with sources |

## Screenshots

Local stack: real API with fake Airtable/Notion, n8n with the 4 workflows imported, Prometheus + Grafana under the k6 load (18,081 requests, 0 failed).

<!-- gallery:screenshots:start -->
8 screenshots from local runs (showcase, not client data).

<table>
<tr><td width="50%" valign="top"><a href="docs/screenshots/01-workflows.png"><img src="docs/screenshots/01-workflows.png" alt="n8n: the 4 workflows as code, imported"></a><br><sub>n8n: the 4 workflows as code, imported</sub></td><td width="50%" valign="top"><a href="docs/screenshots/02-onboarding.png"><img src="docs/screenshots/02-onboarding.png" alt="Client onboarding: form, DTO, API, poll until done, welcome email"></a><br><sub>Client onboarding: form, DTO, API, poll until done, welcome email</sub></td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/03-invoicing.png"><img src="docs/screenshots/03-invoicing.png" alt="Monthly invoicing: schedule calls the exactly-once invoice run"></a><br><sub>Monthly invoicing: schedule calls the exactly-once invoice run</sub></td><td width="50%" valign="top"><a href="docs/screenshots/04-weekly-reports.png"><img src="docs/screenshots/04-weekly-reports.png" alt="Weekly reports: Airtable clients, one at a time, Apps Script sheet + PDF + email"></a><br><sub>Weekly reports: Airtable clients, one at a time, Apps Script sheet + PDF + email</sub></td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/05-dead-letter.png"><img src="docs/screenshots/05-dead-letter.png" alt="Dead-letter alert: hourly check, email when jobs are stuck"></a><br><sub>Dead-letter alert: hourly check, email when jobs are stuck</sub></td><td width="50%" valign="top"><a href="docs/screenshots/06-grafana.png"><img src="docs/screenshots/06-grafana.png" alt="Ops dashboard under load: req/s per route, p95, webhooks, 99% report cache hits"></a><br><sub>Ops dashboard under load: req/s per route, p95, webhooks, 99% report cache hits</sub></td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/07-alerts.png"><img src="docs/screenshots/07-alerts.png" alt="SLO alert rules loaded in Prometheus"></a><br><sub>SLO alert rules loaded in Prometheus</sub></td><td width="50%" valign="top"><a href="docs/screenshots/08-api.png"><img src="docs/screenshots/08-api.png" alt="API contract (OpenAPI 3.1, role-scoped keys)"></a><br><sub>API contract (OpenAPI 3.1, role-scoped keys)</sub></td></tr>
</table>
<!-- gallery:screenshots:end -->

## Architecture

<!-- gallery:architecture:start -->
Nine draw.io diagrams; source in `docs/diagrams/architecture.drawio`. Click for full size.

<table>
<tr><td width="33%" valign="top"><a href="docs/diagrams/1-context.png"><img src="docs/diagrams/1-context.png" alt="1. System context"></a><br><sub>1. System context</sub></td><td width="33%" valign="top"><a href="docs/diagrams/2-containers.png"><img src="docs/diagrams/2-containers.png" alt="2. Containers"></a><br><sub>2. Containers</sub></td><td width="33%" valign="top"><a href="docs/diagrams/3-deployment.png"><img src="docs/diagrams/3-deployment.png" alt="3. Deployment"></a><br><sub>3. Deployment</sub></td></tr>
<tr><td width="33%" valign="top"><a href="docs/diagrams/4-data-flow.png"><img src="docs/diagrams/4-data-flow.png" alt="4. Data flow"></a><br><sub>4. Data flow</sub></td><td width="33%" valign="top"><a href="docs/diagrams/5-sequence.png"><img src="docs/diagrams/5-sequence.png" alt="5. Sequence: invoice run"></a><br><sub>5. Sequence: invoice run</sub></td><td width="33%" valign="top"><a href="docs/diagrams/6-use-cases.png"><img src="docs/diagrams/6-use-cases.png" alt="6. Use cases"></a><br><sub>6. Use cases</sub></td></tr>
<tr><td width="33%" valign="top"><a href="docs/diagrams/7-modules.png"><img src="docs/diagrams/7-modules.png" alt="7. Modules and classes"></a><br><sub>7. Modules and classes</sub></td><td width="33%" valign="top"><a href="docs/diagrams/8-data-model.png"><img src="docs/diagrams/8-data-model.png" alt="8. ERD"></a><br><sub>8. ERD</sub></td><td width="33%" valign="top"><a href="docs/diagrams/9-state-machines.png"><img src="docs/diagrams/9-state-machines.png" alt="9. Invoice states"></a><br><sub>9. Invoice states</sub></td></tr>
</table>
<!-- gallery:architecture:end -->

## Run it

```bash
cp .env.example .env        # fill in test-mode keys
docker compose up -d        # api, 2 workers, n8n, postgres, prometheus, grafana
npm ci && npm run setup:airtable -- --dry
```

Tests:

```bash
npm test                    # unit + contract
npm run test:integration    # needs Docker
npm run validate:n8n
```

Deploy: [docs/runbook.md](docs/runbook.md).

## Cloud version

Terraform for Hetzner (`deploy/`): one cx22 VM, about 5 EUR a month, SaaS plans extra. Deploy steps: [docs/runbook.md](docs/runbook.md).

## Decisions

<!-- gallery:decisions:start -->
- [1. Airtable is the system of record, Postgres only for plumbing](docs/adr/0001-airtable-as-system-of-record.md)
- [2. Queue: pg-boss on the same Postgres](docs/adr/0002-pg-boss-queue.md)
- [3. Exactly-once invoices across Airtable and Stripe](docs/adr/0003-exactly-once-invoicing.md)
- [4. n8n for triggers and glue, code for rules](docs/adr/0004-n8n-for-orchestration.md)
- [5. Notion API 2025-09-03 (data sources)](docs/adr/0005-notion-data-sources.md)
- [6. Runtime and tooling versions](docs/adr/0006-typescript-6-and-tooling.md)
<!-- gallery:decisions:end -->

## Limits

- Airtable base, Notion pages, Google Sheets and the Softr portal need the owner's accounts (not shown).
- Load runs used a fake Airtable with 150 ms latency per call, on a laptop.
