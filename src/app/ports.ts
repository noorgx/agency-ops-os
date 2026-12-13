/**
 * Interfaces at the module edge. Use cases depend on these, adapters implement them.
 * Records are plain DTOs: no Airtable, Notion or Stripe types leak past this file.
 */
import type { InvoiceState } from '../domain/invoice-state.js';
import type { InvoiceLine, Period } from '../domain/invoicing.js';

export type ClientStatus = 'Onboarding' | 'Active' | 'Paused' | 'Closed';

export interface ClientRecord {
  id: string;
  name: string;
  contactName: string;
  email: string;
  currency: string;
  defaultRateMinor: number | null;
  status: ClientStatus;
  stripeCustomerId: string | null;
  notionPageUrl: string | null;
}

export interface ProjectRecord {
  id: string;
  clientId: string;
  name: string;
  budgetMinutes: number | null;
  rateMinor: number | null;
}

export interface TeamMemberRecord {
  id: string;
  name: string;
  capacityMinutes: number;
}

export interface TimeEntryRecord {
  id: string;
  projectId: string;
  personId: string | null;
  date: string;
  minutes: number;
  billable: boolean;
  billed: boolean;
  /** Invoice this entry is linked to, if any. */
  invoiceId: string | null;
}

export interface InvoiceRecord {
  id: string;
  key: string;
  clientId: string;
  period: Period;
  state: InvoiceState;
  stripeInvoiceId: string | null;
  totalMinor: number;
  hostedUrl: string | null;
}

export interface ClientsRepo {
  findByEmail(email: string): Promise<ClientRecord | null>;
  findById(id: string): Promise<ClientRecord | null>;
  listActive(): Promise<ClientRecord[]>;
  create(input: Omit<ClientRecord, 'id'>): Promise<ClientRecord>;
  update(id: string, patch: Partial<Omit<ClientRecord, 'id'>>): Promise<ClientRecord>;
}

export interface ProjectsRepo {
  listByClient(clientId: string): Promise<ProjectRecord[]>;
  create(input: Omit<ProjectRecord, 'id'>): Promise<ProjectRecord>;
}

export interface TeamRepo {
  list(): Promise<TeamMemberRecord[]>;
}

export interface TimeEntriesRepo {
  /** Entries dated on or before `until` for these projects. */
  listForProjects(projectIds: string[], until: string): Promise<TimeEntryRecord[]>;
  listBetween(from: string, to: string): Promise<TimeEntryRecord[]>;
  markBilled(entryIds: string[], invoiceId: string): Promise<void>;
}

export interface InvoicesRepo {
  findByKey(key: string): Promise<InvoiceRecord | null>;
  findByStripeId(stripeInvoiceId: string): Promise<InvoiceRecord | null>;
  create(input: Omit<InvoiceRecord, 'id'>): Promise<InvoiceRecord>;
  update(id: string, patch: Partial<Omit<InvoiceRecord, 'id' | 'key'>>): Promise<InvoiceRecord>;
}

export interface BillingPort {
  ensureCustomer(input: { idempotencyKey: string; email: string; name: string }): Promise<string>;
  findInvoiceByKey(key: string): Promise<{ id: string; hostedUrl: string | null } | null>;
  createDraftInvoice(input: {
    key: string;
    customerId: string;
    currency: string;
    lines: InvoiceLine[];
    period: Period;
  }): Promise<{ id: string; hostedUrl: string | null }>;
}

export interface WorkspacePort {
  /** Returns the existing page when one already exists for this email. */
  ensureClientPage(input: { name: string; email: string; projects: string[] }): Promise<{ url: string }>;
}

/** Postgres inbox: true the first time a (source, id) pair is seen, false after. */
export interface Inbox {
  recordOnce(source: string, eventId: string): Promise<boolean>;
}

export interface AuditLog {
  write(entry: { actor: string; action: string; entity: string; entityId: string; data?: unknown }): Promise<void>;
}

export interface JobQueue {
  enqueue(queue: QueueName, data: object, opts: { singletonKey: string }): Promise<string | null>;
}

export const QUEUES = ['onboarding.run', 'invoice.client', 'stripe.event'] as const;
export type QueueName = (typeof QUEUES)[number];

export interface Logger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}
