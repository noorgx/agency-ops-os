/** In-memory port implementations for use-case tests. */
import type {
  AuditLog,
  BillingPort,
  ClientRecord,
  ClientsRepo,
  Inbox,
  InvoiceRecord,
  InvoicesRepo,
  JobQueue,
  ProjectRecord,
  ProjectsRepo,
  QueueName,
  TeamMemberRecord,
  TeamRepo,
  TimeEntriesRepo,
  TimeEntryRecord,
  WorkspacePort,
} from '../../src/app/ports.js';

let seq = 0;
const nextId = (p: string) => `${p}${++seq}`;

export class MemoryClients implements ClientsRepo {
  rows: ClientRecord[] = [];
  async findByEmail(email: string) {
    return this.rows.find((r) => r.email === email) ?? null;
  }
  async findById(id: string) {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async listActive() {
    return this.rows.filter((r) => r.status === 'Active');
  }
  async create(input: Omit<ClientRecord, 'id'>) {
    const row = { id: nextId('recC'), ...input };
    this.rows.push(row);
    return row;
  }
  async update(id: string, patch: Partial<ClientRecord>) {
    const row = this.rows.find((r) => r.id === id)!;
    Object.assign(row, patch);
    return row;
  }
}

export class MemoryProjects implements ProjectsRepo {
  rows: ProjectRecord[] = [];
  async listByClient(clientId: string) {
    return this.rows.filter((r) => r.clientId === clientId);
  }
  async create(input: Omit<ProjectRecord, 'id'>) {
    const row = { id: nextId('recP'), ...input };
    this.rows.push(row);
    return row;
  }
}

export class MemoryTeam implements TeamRepo {
  rows: TeamMemberRecord[] = [];
  async list() {
    return this.rows;
  }
}

export class MemoryEntries implements TimeEntriesRepo {
  rows: TimeEntryRecord[] = [];
  async listForProjects(projectIds: string[], until: string) {
    return this.rows.filter((r) => projectIds.includes(r.projectId) && r.date <= until);
  }
  async listBetween(from: string, to: string) {
    return this.rows.filter((r) => r.date >= from && r.date <= to);
  }
  async markBilled(ids: string[], invoiceId: string) {
    for (const r of this.rows) if (ids.includes(r.id)) Object.assign(r, { billed: true, invoiceId });
  }
}

export class MemoryInvoices implements InvoicesRepo {
  rows: InvoiceRecord[] = [];
  async findByKey(key: string) {
    return this.rows.find((r) => r.key === key) ?? null;
  }
  async findByStripeId(id: string) {
    return this.rows.find((r) => r.stripeInvoiceId === id) ?? null;
  }
  async create(input: Omit<InvoiceRecord, 'id'>) {
    if (this.rows.some((r) => r.key === input.key)) throw new Error('duplicate key');
    const row = { id: nextId('recI'), ...input };
    this.rows.push(row);
    return row;
  }
  async update(id: string, patch: Partial<InvoiceRecord>) {
    const row = this.rows.find((r) => r.id === id)!;
    Object.assign(row, patch);
    return row;
  }
}

/** Fake Stripe that honours idempotency keys like the real API. */
export class MemoryBilling implements BillingPort {
  customers = new Map<string, string>();
  invoices = new Map<string, { id: string; hostedUrl: string | null; lines: number }>();
  failNextCreate = false;
  createCalls = 0;
  async ensureCustomer(input: { idempotencyKey: string }) {
    if (!this.customers.has(input.idempotencyKey)) this.customers.set(input.idempotencyKey, nextId('cus_'));
    return this.customers.get(input.idempotencyKey)!;
  }
  async findInvoiceByKey(key: string) {
    const inv = this.invoices.get(key);
    return inv ? { id: inv.id, hostedUrl: inv.hostedUrl } : null;
  }
  async createDraftInvoice(input: { key: string; lines: unknown[] }) {
    this.createCalls++;
    if (!this.invoices.has(input.key)) {
      this.invoices.set(input.key, { id: nextId('in_'), hostedUrl: null, lines: input.lines.length });
    }
    if (this.failNextCreate) {
      // Stripe made the invoice, but the response never reached us.
      this.failNextCreate = false;
      throw new Error('socket hang up');
    }
    const inv = this.invoices.get(input.key)!;
    return { id: inv.id, hostedUrl: inv.hostedUrl };
  }
}

export class MemoryWorkspace implements WorkspacePort {
  pages = new Map<string, string>();
  async ensureClientPage(input: { email: string }) {
    if (!this.pages.has(input.email)) this.pages.set(input.email, `https://notion.so/${nextId('page')}`);
    return { url: this.pages.get(input.email)! };
  }
}

export class MemoryInbox implements Inbox {
  seen = new Set<string>();
  async recordOnce(source: string, id: string) {
    const k = `${source}:${id}`;
    if (this.seen.has(k)) return false;
    this.seen.add(k);
    return true;
  }
}

export class MemoryQueue implements JobQueue {
  jobs: { queue: QueueName; data: object; singletonKey: string }[] = [];
  async enqueue(queue: QueueName, data: object, opts: { singletonKey: string }) {
    if (this.jobs.some((j) => j.queue === queue && j.singletonKey === opts.singletonKey)) return null;
    this.jobs.push({ queue, data, singletonKey: opts.singletonKey });
    return nextId('job');
  }
}

export class MemoryAudit implements AuditLog {
  entries: { action: string; entityId: string }[] = [];
  async write(e: { action: string; entityId: string }) {
    this.entries.push(e);
  }
}

export const silentLog = { info() {}, warn() {}, error() {} };
