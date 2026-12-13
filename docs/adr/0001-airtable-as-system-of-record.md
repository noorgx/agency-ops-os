# 1. Airtable is the system of record, Postgres only for plumbing

Date: 2026-12-13. Status: accepted.

## Context
Agency staff live in Airtable (time logging, project views). The ops back end needs a place for webhook dedupe, the job queue and the audit log.

## Options
| Option | For | Against |
|---|---|---|
| Airtable only | One store | No transactions, no unique keys, 5 req/s per base |
| Postgres as the main store, sync to Airtable | Real constraints | Two sources of truth, a sync job to maintain |
| **Airtable for business data, Postgres for inbox, queue, audit** | Staff keep their tool; plumbing gets transactions | Idempotency must be designed around Airtable |

## Decision
Business records (clients, projects, time, invoices) stay in Airtable. Postgres holds `inbox_events`, `audit_log` and the pg-boss queue.

## Consequences
- Airtable has no unique index, so the invoice key is claimed by a "creating" row and every step checks before it writes (ADR 3).
- Rate limit handled in one place: token bucket at 5 req/s, retry on 429 with backoff and jitter, circuit breaker.
- Sources: [Airtable Web API limits](https://airtable.com/developers/web/api/rate-limits), [create table](https://airtable.com/developers/web/api/create-table).
