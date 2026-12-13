import type {
  ClientRecord,
  ClientsRepo,
  ClientStatus,
  InvoiceRecord,
  InvoicesRepo,
  ProjectRecord,
  ProjectsRepo,
  TeamMemberRecord,
  TeamRepo,
  TimeEntriesRepo,
  TimeEntryRecord,
} from '../../app/ports.js';
import type { InvoiceState } from '../../domain/invoice-state.js';
import { hoursToMinutes } from '../../domain/time.js';
import type { ReadCache } from '../cache.js';
import { formulaString, type AirtableClient, type AirtableRecord } from './client.js';

/** Airtable field names live here and in schema/airtable-base.json only. */
type ClientFields = {
  Name: string;
  Contact: string;
  Email: string;
  Currency: string;
  'Hourly Rate': number;
  Status: ClientStatus;
  'Stripe Customer ID': string;
  'Notion Page': string;
};
type ProjectFields = { Name: string; Client: string[]; 'Budget Hours': number; 'Hourly Rate': number };
type TeamFields = { Name: string; 'Weekly Capacity Hours': number };
type EntryFields = { Project: string[]; Person: string[]; Date: string; Hours: number; Billable: boolean; Invoice: string[] };
type InvoiceFields = {
  'Invoice Key': string;
  Client: string[];
  'Period Start': string;
  'Period End': string;
  State: InvoiceState;
  Total: number;
  'Stripe Invoice ID': string;
  'Hosted URL': string;
};

const toMinor = (n: number | undefined) => (n == null ? null : Math.round(n * 100));
const fromMinor = (n: number | null | undefined) => (n == null ? undefined : n / 100);

function mapClient(r: AirtableRecord<Partial<ClientFields>>): ClientRecord {
  const f = r.fields;
  return {
    id: r.id,
    name: f.Name ?? '',
    contactName: f.Contact ?? '',
    email: (f.Email ?? '').toLowerCase(),
    currency: f.Currency ?? 'USD',
    defaultRateMinor: toMinor(f['Hourly Rate']),
    status: f.Status ?? 'Onboarding',
    stripeCustomerId: f['Stripe Customer ID'] || null,
    notionPageUrl: f['Notion Page'] || null,
  };
}

function clientFields(c: Partial<Omit<ClientRecord, 'id'>>): Partial<ClientFields> {
  const f: Partial<ClientFields> = {};
  if (c.name !== undefined) f.Name = c.name;
  if (c.contactName !== undefined) f.Contact = c.contactName;
  if (c.email !== undefined) f.Email = c.email;
  if (c.currency !== undefined) f.Currency = c.currency;
  if (c.defaultRateMinor !== undefined) f['Hourly Rate'] = fromMinor(c.defaultRateMinor);
  if (c.status !== undefined) f.Status = c.status;
  if (c.stripeCustomerId !== undefined) f['Stripe Customer ID'] = c.stripeCustomerId ?? '';
  if (c.notionPageUrl !== undefined) f['Notion Page'] = c.notionPageUrl ?? '';
  return f;
}

export class AirtableClients implements ClientsRepo {
  constructor(
    private readonly at: AirtableClient,
    private readonly cache: ReadCache,
  ) {}
  async findByEmail(email: string) {
    const rows = await this.at.list<Partial<ClientFields>>('Clients', {
      filterByFormula: `LOWER({Email}) = ${formulaString(email.toLowerCase())}`,
    });
    return rows[0] ? mapClient(rows[0]) : null;
  }
  async findById(id: string) {
    const hit = await this.cache.get(`clients:id:${id}`, async () => {
      const r = await this.at.get<Partial<ClientFields>>('Clients', id);
      return { client: r ? mapClient(r) : null };
    });
    return hit.client;
  }
  async listActive() {
    return this.cache.get('clients:active', async () =>
      (await this.at.list<Partial<ClientFields>>('Clients', { filterByFormula: `{Status} = 'Active'` })).map(mapClient),
    );
  }
  async create(input: Omit<ClientRecord, 'id'>) {
    this.cache.invalidate('clients:');
    return mapClient(await this.at.create<Partial<ClientFields>>('Clients', clientFields(input)));
  }
  async update(id: string, patch: Partial<Omit<ClientRecord, 'id'>>) {
    this.cache.invalidate('clients:');
    return mapClient(await this.at.update<Partial<ClientFields>>('Clients', id, clientFields(patch)));
  }
}

function mapProject(r: AirtableRecord<Partial<ProjectFields>>): ProjectRecord {
  return {
    id: r.id,
    clientId: r.fields.Client?.[0] ?? '',
    name: r.fields.Name ?? '',
    budgetMinutes: r.fields['Budget Hours'] == null ? null : hoursToMinutes(r.fields['Budget Hours']),
    rateMinor: toMinor(r.fields['Hourly Rate']),
  };
}

export class AirtableProjects implements ProjectsRepo {
  constructor(
    private readonly at: AirtableClient,
    private readonly cache: ReadCache,
  ) {}
  /** Linked-record formulas match on the primary field, so we filter by client id in code. */
  async listByClient(clientId: string) {
    const all = await this.cache.get('projects:all', async () =>
      (await this.at.list<Partial<ProjectFields>>('Projects')).map(mapProject),
    );
    return all.filter((p) => p.clientId === clientId);
  }
  async create(input: Omit<ProjectRecord, 'id'>) {
    this.cache.invalidate('projects:');
    return mapProject(
      await this.at.create<Partial<ProjectFields>>('Projects', {
        Name: input.name,
        Client: [input.clientId],
        'Budget Hours': input.budgetMinutes == null ? undefined : input.budgetMinutes / 60,
        'Hourly Rate': fromMinor(input.rateMinor),
      }),
    );
  }
}

export class AirtableTeam implements TeamRepo {
  constructor(
    private readonly at: AirtableClient,
    private readonly cache: ReadCache,
  ) {}
  async list(): Promise<TeamMemberRecord[]> {
    return this.cache.get('team:all', async () =>
      (await this.at.list<Partial<TeamFields>>('Team')).map((r) => ({
        id: r.id,
        name: r.fields.Name ?? '',
        capacityMinutes: hoursToMinutes(r.fields['Weekly Capacity Hours'] ?? 0),
      })),
    );
  }
}

function mapEntry(r: AirtableRecord<Partial<EntryFields>>): TimeEntryRecord {
  return {
    id: r.id,
    projectId: r.fields.Project?.[0] ?? '',
    personId: r.fields.Person?.[0] ?? null,
    date: r.fields.Date ?? '',
    minutes: hoursToMinutes(r.fields.Hours ?? 0),
    billable: r.fields.Billable ?? false,
    billed: (r.fields.Invoice?.length ?? 0) > 0,
    invoiceId: r.fields.Invoice?.[0] ?? null,
  };
}

const dateFormula = (op: string, d: string) => `IS_${op}({Date}, DATETIME_PARSE(${formulaString(d)}, 'YYYY-MM-DD'))`;

/**
 * Read model for reports: one shared snapshot of all entries, cached for the TTL and loaded once
 * however many reports ask at the same time. Invoicing never uses it (it reads fresh data).
 */
export class CachedTimeEntries implements TimeEntriesRepo {
  constructor(
    private readonly at: AirtableClient,
    private readonly cache: ReadCache,
  ) {}
  private all() {
    return this.cache.get('entries:all', async () => (await this.at.list<Partial<EntryFields>>('Time Entries')).map(mapEntry));
  }
  async listForProjects(projectIds: string[], until: string) {
    const wanted = new Set(projectIds);
    return (await this.all()).filter((e) => wanted.has(e.projectId) && e.date <= until);
  }
  async listBetween(from: string, to: string) {
    return (await this.all()).filter((e) => e.date >= from && e.date <= to);
  }
  async markBilled(): Promise<void> {
    throw new Error('CachedTimeEntries is read only');
  }
}

export class AirtableTimeEntries implements TimeEntriesRepo {
  constructor(private readonly at: AirtableClient) {}
  async listForProjects(projectIds: string[], until: string) {
    if (projectIds.length === 0) return [];
    const wanted = new Set(projectIds);
    const rows = await this.at.list<Partial<EntryFields>>('Time Entries', {
      filterByFormula: `NOT(${dateFormula('AFTER', until)})`,
    });
    return rows.map(mapEntry).filter((e) => wanted.has(e.projectId));
  }
  async listBetween(from: string, to: string) {
    const rows = await this.at.list<Partial<EntryFields>>('Time Entries', {
      filterByFormula: `AND(NOT(${dateFormula('BEFORE', from)}), NOT(${dateFormula('AFTER', to)}))`,
    });
    return rows.map(mapEntry);
  }
  async markBilled(entryIds: string[], invoiceId: string) {
    await this.at.updateMany<Partial<EntryFields>>(
      'Time Entries',
      entryIds.map((id) => ({ id, fields: { Invoice: [invoiceId] } })),
    );
  }
}

function mapInvoice(r: AirtableRecord<Partial<InvoiceFields>>): InvoiceRecord {
  const f = r.fields;
  return {
    id: r.id,
    key: f['Invoice Key'] ?? '',
    clientId: f.Client?.[0] ?? '',
    period: { start: f['Period Start'] ?? '', end: f['Period End'] ?? '' },
    state: f.State ?? 'creating',
    stripeInvoiceId: f['Stripe Invoice ID'] || null,
    totalMinor: toMinor(f.Total) ?? 0,
    hostedUrl: f['Hosted URL'] || null,
  };
}

function invoiceFields(i: Partial<Omit<InvoiceRecord, 'id'>>): Partial<InvoiceFields> {
  const f: Partial<InvoiceFields> = {};
  if (i.key !== undefined) f['Invoice Key'] = i.key;
  if (i.clientId !== undefined) f.Client = [i.clientId];
  if (i.period !== undefined) {
    f['Period Start'] = i.period.start;
    f['Period End'] = i.period.end;
  }
  if (i.state !== undefined) f.State = i.state;
  if (i.totalMinor !== undefined) f.Total = i.totalMinor / 100;
  if (i.stripeInvoiceId !== undefined) f['Stripe Invoice ID'] = i.stripeInvoiceId ?? '';
  if (i.hostedUrl !== undefined) f['Hosted URL'] = i.hostedUrl ?? '';
  return f;
}

export class AirtableInvoices implements InvoicesRepo {
  constructor(private readonly at: AirtableClient) {}
  private async findBy(field: string, value: string) {
    const rows = await this.at.list<Partial<InvoiceFields>>('Invoices', {
      filterByFormula: `{${field}} = ${formulaString(value)}`,
    });
    return rows[0] ? mapInvoice(rows[0]) : null;
  }
  findByKey(key: string) {
    return this.findBy('Invoice Key', key);
  }
  findByStripeId(id: string) {
    return this.findBy('Stripe Invoice ID', id);
  }
  async create(input: Omit<InvoiceRecord, 'id'>) {
    return mapInvoice(await this.at.create<Partial<InvoiceFields>>('Invoices', invoiceFields(input)));
  }
  async update(id: string, patch: Partial<Omit<InvoiceRecord, 'id' | 'key'>>) {
    return mapInvoice(await this.at.update<Partial<InvoiceFields>>('Invoices', id, invoiceFields(patch)));
  }
}
