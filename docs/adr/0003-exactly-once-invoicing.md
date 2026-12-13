# 3. Exactly-once invoices across Airtable and Stripe

Date: 2026-12-13. Status: accepted.

## Context
A crash or timeout between "Stripe made the invoice" and "we saved it" must not bill a client twice.

## Decision
Key = `inv_<clientId>_<periodStart>_<periodEnd>`. Steps:
1. Airtable invoice row with the key, state `creating`.
2. Stripe: search by `metadata.invoice_key` (for retries after Stripe's 24 h idempotency window), else create with `Idempotency-Key: <key>`. Line items use `<key>_line_<n>`.
3. Link the time entries to the invoice. A retry still counts entries already linked to this same invoice.
4. State `draft` (this means every step is done).

## Consequences
- Tests cover a lost Stripe reply and a stop between steps 3 and 4: one Stripe invoice, one row, every entry billed once.
- Stripe search is eventually consistent; the idempotency key covers the first 24 h, search covers later retries.
- Source: [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests), [Search API](https://docs.stripe.com/search).
