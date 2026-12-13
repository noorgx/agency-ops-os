import { DomainError } from './errors.js';

export const INVOICE_STATES = ['creating', 'draft', 'open', 'paid', 'void', 'uncollectible'] as const;
export type InvoiceState = (typeof INVOICE_STATES)[number];
export type InvoiceEvent = 'created' | 'finalize' | 'pay' | 'void' | 'mark_uncollectible';

/** state -> event -> next state. Missing pair = not allowed. */
const TABLE: Record<InvoiceState, Partial<Record<InvoiceEvent, InvoiceState>>> = {
  creating: { created: 'draft' },
  draft: { finalize: 'open', pay: 'paid', void: 'void' },
  open: { pay: 'paid', void: 'void', mark_uncollectible: 'uncollectible' },
  uncollectible: { pay: 'paid', void: 'void' },
  paid: {},
  void: {},
};

const RESULT_OF: Record<InvoiceEvent, InvoiceState> = {
  created: 'draft',
  finalize: 'open',
  pay: 'paid',
  void: 'void',
  mark_uncollectible: 'uncollectible',
};

export function transition(from: InvoiceState, event: InvoiceEvent): { state: InvoiceState; changed: boolean } {
  // Webhooks repeat. An event that lands on the state we are already in is a no-op.
  if (RESULT_OF[event] === from) return { state: from, changed: false };
  const next = TABLE[from][event];
  if (!next) throw new DomainError('invoice_transition_invalid', `Invoice cannot go from ${from} on ${event}`);
  return { state: next, changed: true };
}

export function eventFromStripe(type: string): InvoiceEvent | null {
  switch (type) {
    case 'invoice.finalized':
      return 'finalize';
    case 'invoice.paid':
      return 'pay';
    case 'invoice.voided':
      return 'void';
    case 'invoice.marked_uncollectible':
      return 'mark_uncollectible';
    default:
      return null;
  }
}
