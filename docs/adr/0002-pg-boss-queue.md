# 2. Queue: pg-boss on the same Postgres

Date: 2026-12-13. Status: accepted.

## Context
Onboarding and invoicing call three outside APIs and must survive their outages. Webhooks must be answered fast.

## Options
| Option | For | Against |
|---|---|---|
| n8n retries only | No extra parts | No DLQ, state hidden inside n8n |
| Redis + BullMQ | Fast, popular | One more service to run and back up |
| SQS | Managed | Ties a 5 EUR VM stack to AWS |
| **pg-boss** | Postgres is already there; retries, backoff, dead-letter queues, singleton keys built in | Lower throughput than Redis (fine at agency scale) |

## Decision
pg-boss 12. Per queue: 5 retries, exponential backoff with jitter up to 300 s, then `<queue>.dlq`. Policy `exclusive` keeps one live job per singleton key (email, invoice key, Stripe event id). A domain error completes the job as "rejected" instead of retrying (poison message).

## Consequences
- n8n triggers work and reads job status; it does not own retries.
- Hourly n8n workflow alerts on new dead letters.
- Source: [pg-boss docs](https://timgit.github.io/pg-boss/).
