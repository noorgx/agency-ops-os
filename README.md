# Agency Ops OS

Back office for a small agency on Airtable, Notion and Google Sheets: client onboarding, time to Stripe invoice, weekly client reports, a client portal.

Showcase project. Data in tests and load runs is synthetic.

![Containers](docs/diagrams/02-containers.png)

## What it does
| Flow | Trigger | Result |
|---|---|---|
| Onboarding | n8n intake form | Airtable client + projects, Stripe customer, Notion page with checklist, welcome email |
| Invoicing | 1st of month, 06:00 UTC | One Stripe draft invoice per client from billable Airtable hours, entries marked billed |
| Payments | Stripe webhook | Invoice state in Airtable follows Stripe (open, paid, void) |
| Weekly report | Monday 07:00 UTC | Per client: Google Sheets tab, PDF, email; team utilization tab with chart |
| Portal | Client login (Softr) | Own projects, hours, invoices, pay link |
| Ops | Hourly | Email when jobs land in a dead-letter queue |

## Stack
- **Ops API + workers:** Node 22, TypeScript, Fastify 5, zod, pg-boss 12 on Postgres 17
- **Automations:** n8n 2.x (self-hosted, 4 workflows as code)
- **Google:** Apps Script (TypeScript, esbuild, clasp), Sheets, Gmail
- **SaaS:** Airtable (base schema as code), Notion API 2025-09-03, Stripe, Softr
- **Ops:** Docker Compose, Terraform (Hetzner), Caddy, Prometheus, Grafana, OpenTelemetry
- **Tests:** Vitest, Testcontainers, stripe-mock, k6

## Design
- Hexagonal: `domain/` (pure rules), `app/` (use cases + ports), `adapters/`, `http/`. ESLint blocks framework imports in the domain.
- Contract first: [openapi/openapi.yaml](openapi/openapi.yaml), zod DTOs, RFC 9457 errors, contract tests check every route and response.
- Exactly-once invoices: invoice key + Stripe idempotency keys + metadata lookup; safe to retry at any step ([ADR 3](docs/adr/0003-exactly-once-invoicing.md)).
- Queue: 5 retries, exponential backoff with jitter, dead-letter queues, poison messages rejected ([ADR 2](docs/adr/0002-pg-boss-queue.md)).
- Webhooks: signature check, Postgres inbox dedupe, then queue.
- Airtable client: 5 req/s token bucket, retry on 429/5xx, circuit breaker, 10 s timeouts, bulkhead with fast 503.
- Cache-aside with stampede guard; reports carry ETag and `Cache-Control`.
- Auth: role-scoped API keys (automation, reporter), constant-time compare, rate limit per IP.
- Observability: Prometheus metrics, Grafana dashboard, SLO alerts, request ids in logs, OTel traces.

All diagrams (C4 context and containers, deployment, data flow, sequence with failure path, use cases, modules, ERD, invoice states): [docs/diagrams](docs/diagrams).

## Numbers
| Check | Result |
|---|---|
| Unit + contract tests | 61 passing |
| Integration (Postgres, pg-boss, stripe-mock, fake Airtable and Notion) | 7 flows passing, incl. a 429 retry, duplicate webhook, repeat invoice run |
| Load, steady state, 60 s | 283 req/s, 18,082 requests, 0 errors |
| Weekly report (cache warm) | p50 0.6 ms, p95 0.9 ms, p99 1.2 ms |
| Stripe webhook (verify, inbox, enqueue) | p50 6.5 ms, p95 117 ms, p99 182 ms |
| Cold report, 5,000 time entries | 10.6 s (51 Airtable pages at 5 req/s), then shared by all reports for 60 s |
| Hosting | Hetzner cx22 VM, about 5 EUR a month, SaaS plans extra |

Load runs: laptop, Docker Desktop, fake Airtable with 150 ms latency per call. Script: [loadtest/k6.js](loadtest/k6.js).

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

## Repo map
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
