import { describe, expect, it } from 'vitest';
import { eventFromStripe, transition } from '../../src/domain/invoice-state.js';
import { DomainError } from '../../src/domain/errors.js';

describe('invoice state machine', () => {
  it('walks the happy path', () => {
    expect(transition('creating', 'created')).toEqual({ state: 'draft', changed: true });
    expect(transition('draft', 'finalize')).toEqual({ state: 'open', changed: true });
    expect(transition('open', 'pay')).toEqual({ state: 'paid', changed: true });
  });

  it('treats a repeated event as a no-op', () => {
    expect(transition('paid', 'pay')).toEqual({ state: 'paid', changed: false });
  });

  it('allows paying a draft (Stripe can finalize and pay at once)', () => {
    expect(transition('draft', 'pay')).toEqual({ state: 'paid', changed: true });
  });

  it('blocks moves out of a final state', () => {
    expect(() => transition('void', 'pay')).toThrow(DomainError);
    expect(() => transition('paid', 'void')).toThrow(DomainError);
  });

  it('maps Stripe event types', () => {
    expect(eventFromStripe('invoice.finalized')).toBe('finalize');
    expect(eventFromStripe('invoice.paid')).toBe('pay');
    expect(eventFromStripe('invoice.voided')).toBe('void');
    expect(eventFromStripe('invoice.marked_uncollectible')).toBe('mark_uncollectible');
    expect(eventFromStripe('customer.created')).toBeNull();
  });
});
