import Stripe from 'stripe';
import type { BillingPort } from '../../app/ports.js';
import type { InvoiceLine, Period } from '../../domain/invoicing.js';
import type { StripeEventDto } from '../../app/stripe-events.js';

export interface StripeOptions {
  secretKey: string;
  webhookSecret: string;
  /** Point at stripe-mock in tests: http://localhost:12111 */
  apiUrl?: string;
}

export function createStripe(opts: StripeOptions): Stripe {
  const url = opts.apiUrl ? new URL(opts.apiUrl) : null;
  return new Stripe(opts.secretKey, {
    timeout: 10_000,
    maxNetworkRetries: 2,
    ...(url
      ? {
          host: url.hostname,
          port: url.port || (url.protocol === 'https:' ? 443 : 80),
          protocol: url.protocol.replace(':', '') as 'http' | 'https',
        }
      : {}),
  });
}

export class StripeBilling implements BillingPort {
  constructor(private readonly stripe: Stripe) {}

  async ensureCustomer(input: { idempotencyKey: string; email: string; name: string }): Promise<string> {
    const c = await this.stripe.customers.create(
      { email: input.email, name: input.name, metadata: { source: 'agency-ops-os' } },
      { idempotencyKey: input.idempotencyKey },
    );
    return c.id;
  }

  /**
   * Stripe keeps idempotency keys for 24 h. For retries after that, look the invoice up by
   * metadata first. Check the key on the result: search is eventually consistent and loose.
   */
  async findInvoiceByKey(key: string): Promise<{ id: string; hostedUrl: string | null } | null> {
    const res = await this.stripe.invoices.search({ query: `metadata['invoice_key']:'${key}'`, limit: 1 });
    const inv = res.data.find((i) => i.metadata?.invoice_key === key);
    return inv?.id ? { id: inv.id, hostedUrl: inv.hosted_invoice_url ?? null } : null;
  }

  async createDraftInvoice(input: {
    key: string;
    customerId: string;
    currency: string;
    lines: InvoiceLine[];
    period: Period;
  }): Promise<{ id: string; hostedUrl: string | null }> {
    const currency = input.currency.toLowerCase();
    const invoice = await this.stripe.invoices.create(
      {
        customer: input.customerId,
        currency,
        collection_method: 'send_invoice',
        days_until_due: 14,
        auto_advance: false,
        pending_invoice_items_behavior: 'exclude',
        description: `Services ${input.period.start} to ${input.period.end}`,
        metadata: { invoice_key: input.key, period_start: input.period.start, period_end: input.period.end },
      },
      { idempotencyKey: input.key },
    );
    for (const [i, line] of input.lines.entries()) {
      await this.stripe.invoiceItems.create(
        {
          customer: input.customerId,
          invoice: invoice.id!,
          currency,
          amount: line.amountMinor,
          description: line.description,
          metadata: { project_id: line.projectId, minutes: String(line.minutes) },
        },
        { idempotencyKey: `${input.key}_line_${i}` },
      );
    }
    return { id: invoice.id!, hostedUrl: invoice.hosted_invoice_url ?? null };
  }
}

/** Verifies the Stripe-Signature header and returns the DTO, or throws. */
export function parseStripeWebhook(stripe: Stripe, rawBody: Buffer | string, signature: string, secret: string): StripeEventDto {
  const event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  const obj = event.data.object as { object?: string; id?: string; hosted_invoice_url?: string | null };
  const isInvoice = obj.object === 'invoice';
  return {
    id: event.id,
    type: event.type,
    invoiceId: isInvoice ? (obj.id ?? null) : null,
    hostedUrl: isInvoice ? (obj.hosted_invoice_url ?? null) : null,
  };
}
