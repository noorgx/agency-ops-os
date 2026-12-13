import { eventFromStripe, transition } from '../domain/invoice-state.js';
import type { AuditLog, Inbox, InvoicesRepo, JobQueue, Logger } from './ports.js';

/** Minimal event shape we rely on. The adapter checks the signature before building it. */
export interface StripeEventDto {
  id: string;
  type: string;
  invoiceId: string | null;
  hostedUrl: string | null;
}

/** Webhook edge: dedupe in the inbox, queue the work, answer Stripe fast. */
export async function acceptStripeEvent(
  deps: { inbox: Inbox; queue: JobQueue },
  event: StripeEventDto,
): Promise<'queued' | 'duplicate' | 'ignored'> {
  if (!eventFromStripe(event.type) || !event.invoiceId) return 'ignored';
  const first = await deps.inbox.recordOnce('stripe', event.id);
  if (!first) return 'duplicate';
  await deps.queue.enqueue('stripe.event', event, { singletonKey: event.id });
  return 'queued';
}

export async function applyStripeEvent(
  deps: { invoices: InvoicesRepo; audit: AuditLog; log: Logger },
  event: StripeEventDto,
): Promise<'updated' | 'unchanged' | 'unknown_invoice'> {
  const action = eventFromStripe(event.type);
  if (!action || !event.invoiceId) return 'unchanged';

  const invoice = await deps.invoices.findByStripeId(event.invoiceId);
  if (!invoice) {
    // Invoice made outside this system. Ack it so Stripe stops retrying.
    deps.log.warn({ eventId: event.id, stripeInvoiceId: event.invoiceId }, 'stripe event for unknown invoice');
    return 'unknown_invoice';
  }
  const { state, changed } = transition(invoice.state, action);
  if (!changed) return 'unchanged';
  await deps.invoices.update(invoice.id, { state, hostedUrl: event.hostedUrl ?? invoice.hostedUrl });
  await deps.audit.write({
    actor: 'stripe',
    action: `invoice.${state}`,
    entity: 'invoice',
    entityId: invoice.id,
    data: { eventId: event.id, from: invoice.state },
  });
  return 'updated';
}
