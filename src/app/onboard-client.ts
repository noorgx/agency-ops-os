import { normalizeIntake, type IntakeInput } from '../domain/onboarding.js';
import type { AuditLog, BillingPort, ClientsRepo, ProjectsRepo, WorkspacePort } from './ports.js';

export interface OnboardDeps {
  clients: ClientsRepo;
  projects: ProjectsRepo;
  billing: BillingPort;
  workspace: WorkspacePort;
  audit: AuditLog;
}

export interface OnboardResult {
  clientId: string;
  stripeCustomerId: string;
  notionPageUrl: string;
  createdProjects: number;
}

/**
 * Saga with forward recovery. Every step checks what already exists, so a retry after a crash
 * picks up where the last run stopped and never makes a second client, customer or page.
 */
export async function onboardClient(deps: OnboardDeps, intake: IntakeInput): Promise<OnboardResult> {
  const c = normalizeIntake(intake);

  // 1. Airtable client, found by email
  let client =
    (await deps.clients.findByEmail(c.email)) ??
    (await deps.clients.create({
      name: c.name,
      contactName: c.contactName,
      email: c.email,
      currency: c.currency,
      defaultRateMinor: c.defaultRateMinor,
      status: 'Onboarding',
      stripeCustomerId: null,
      notionPageUrl: null,
    }));

  // 2. Projects, found by name
  const existing = new Set((await deps.projects.listByClient(client.id)).map((p) => p.name.toLowerCase()));
  let createdProjects = 0;
  for (const p of c.projects) {
    if (existing.has(p.name.toLowerCase())) continue;
    await deps.projects.create({ clientId: client.id, name: p.name, budgetMinutes: p.budgetMinutes, rateMinor: null });
    createdProjects++;
  }

  // 3. Stripe customer, deduped by idempotency key
  const stripeCustomerId =
    client.stripeCustomerId ??
    (await deps.billing.ensureCustomer({ idempotencyKey: `${c.onboardingKey}_customer`, email: c.email, name: c.name }));

  // 4. Notion client page
  const notionPageUrl =
    client.notionPageUrl ??
    (await deps.workspace.ensureClientPage({ name: c.name, email: c.email, projects: c.projects.map((p) => p.name) })).url;

  // 5. Done
  if (client.status !== 'Active' || !client.stripeCustomerId || !client.notionPageUrl) {
    client = await deps.clients.update(client.id, { stripeCustomerId, notionPageUrl, status: 'Active' });
    await deps.audit.write({ actor: 'onboarding', action: 'client.activated', entity: 'client', entityId: client.id });
  }

  return { clientId: client.id, stripeCustomerId, notionPageUrl, createdProjects };
}
