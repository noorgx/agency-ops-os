import { buildInvoiceDraft, invoiceKey, type Period } from '../domain/invoicing.js';
import type { AuditLog, BillingPort, ClientsRepo, InvoicesRepo, JobQueue, ProjectsRepo, TimeEntriesRepo } from './ports.js';

export interface InvoicingDeps {
  clients: ClientsRepo;
  projects: ProjectsRepo;
  entries: TimeEntriesRepo;
  invoices: InvoicesRepo;
  billing: BillingPort;
  audit: AuditLog;
  incrementMinutes: number;
}

/** Fan out: one job per active client. The singleton key stops a second run queuing duplicates. */
export async function startInvoiceRun(
  deps: { clients: ClientsRepo; queue: JobQueue },
  period: Period,
): Promise<{ queued: number; skipped: number }> {
  const clients = await deps.clients.listActive();
  let queued = 0;
  for (const c of clients) {
    const id = await deps.queue.enqueue('invoice.client', { clientId: c.id, period }, { singletonKey: invoiceKey(c.id, period) });
    if (id) queued++;
  }
  return { queued, skipped: clients.length - queued };
}

export type InvoiceClientResult =
  | { status: 'created'; invoiceId: string; stripeInvoiceId: string; totalMinor: number }
  | { status: 'exists'; invoiceId: string }
  | { status: 'nothing_to_bill' };

/**
 * Exactly-once effect across Airtable and Stripe:
 * 1. Airtable invoice row keyed by invoiceKey, state "creating" (claims the key)
 * 2. Stripe: look up by metadata key first, then create with the same idempotency key
 * 3. Link the entries to the invoice (a retry still counts entries linked to this same invoice)
 * 4. Save the Stripe id, state "draft". Draft means every step is done.
 * A crash between any two steps is safe to retry.
 */
export async function invoiceClient(deps: InvoicingDeps, clientId: string, period: Period): Promise<InvoiceClientResult> {
  const key = invoiceKey(clientId, period);
  let invoice = await deps.invoices.findByKey(key);
  if (invoice && invoice.state !== 'creating') return { status: 'exists', invoiceId: invoice.id };

  const client = await deps.clients.findById(clientId);
  if (!client) throw new Error(`Client ${clientId} not found`);
  if (!client.stripeCustomerId) throw new Error(`Client ${clientId} has no Stripe customer`);

  const projects = await deps.projects.listByClient(clientId);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const entries = await deps.entries.listForProjects([...byId.keys()], period.end);

  const draft = buildInvoiceDraft(
    client,
    period,
    entries.map((e) => ({
      id: e.id,
      projectId: e.projectId,
      projectName: byId.get(e.projectId)?.name ?? 'Project',
      date: e.date,
      minutes: e.minutes,
      billable: e.billable,
      // Entries linked to this invoice by an earlier, interrupted run still belong to it.
      billed: e.billed && e.invoiceId !== invoice?.id,
      rateMinor: byId.get(e.projectId)?.rateMinor ?? null,
    })),
    { incrementMinutes: deps.incrementMinutes },
  );
  if (!draft) return { status: 'nothing_to_bill' };

  invoice ??= await deps.invoices.create({
    key,
    clientId,
    period,
    state: 'creating',
    stripeInvoiceId: null,
    totalMinor: draft.totalMinor,
    hostedUrl: null,
  });

  const stripe =
    (await deps.billing.findInvoiceByKey(key)) ??
    (await deps.billing.createDraftInvoice({
      key,
      customerId: client.stripeCustomerId,
      currency: draft.currency,
      lines: draft.lines,
      period,
    }));

  await deps.entries.markBilled(draft.entryIds, invoice.id);
  invoice = await deps.invoices.update(invoice.id, {
    state: 'draft',
    stripeInvoiceId: stripe.id,
    hostedUrl: stripe.hostedUrl,
    totalMinor: draft.totalMinor,
  });
  await deps.audit.write({
    actor: 'invoicing',
    action: 'invoice.created',
    entity: 'invoice',
    entityId: invoice.id,
    data: { key, stripeInvoiceId: stripe.id, totalMinor: draft.totalMinor, entries: draft.entryIds.length },
  });
  return { status: 'created', invoiceId: invoice.id, stripeInvoiceId: stripe.id, totalMinor: draft.totalMinor };
}
