import { buildUtilization, buildWeeklyReport, weekBounds, type Utilization, type WeeklyReport } from '../domain/reporting.js';
import type { ClientsRepo, ProjectsRepo, TeamRepo, TimeEntriesRepo } from './ports.js';

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = 'NotFoundError';
  }
}

export async function weeklyReport(
  deps: { clients: ClientsRepo; projects: ProjectsRepo; entries: TimeEntriesRepo },
  clientId: string,
  weekStart: string,
): Promise<WeeklyReport> {
  const week = weekBounds(weekStart);
  const client = await deps.clients.findById(clientId);
  if (!client) throw new NotFoundError(`Client ${clientId}`);
  const projects = await deps.projects.listByClient(clientId);
  const entries = await deps.entries.listForProjects(
    projects.map((p) => p.id),
    week.end,
  );
  return buildWeeklyReport({
    clientId,
    clientName: client.name,
    weekStart,
    projects: projects.map((p) => ({ id: p.id, name: p.name, budgetMinutes: p.budgetMinutes })),
    entries: entries.map((e) => ({ ...e, personId: e.personId ?? '' })),
  });
}

export async function utilization(deps: { team: TeamRepo; entries: TimeEntriesRepo }, weekStart: string): Promise<Utilization> {
  const week = weekBounds(weekStart);
  const [team, entries] = await Promise.all([deps.team.list(), deps.entries.listBetween(week.start, week.end)]);
  return buildUtilization({ weekStart, team, entries: entries.map((e) => ({ ...e, personId: e.personId ?? '' })) });
}
