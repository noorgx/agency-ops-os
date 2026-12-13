import { DomainError } from './errors.js';
import { addDays, assertIsoDate, dayOfWeek } from './time.js';

export interface ReportEntry {
  projectId: string;
  personId: string;
  date: string;
  minutes: number;
  billable: boolean;
}

export interface ReportProject {
  id: string;
  name: string;
  budgetMinutes: number | null;
}

export type BudgetStatus = 'on_track' | 'at_risk' | 'over_budget' | 'no_budget';

export interface WeeklyReport {
  clientId: string;
  clientName: string;
  week: { start: string; end: string };
  totals: { minutes: number; billableMinutes: number };
  projects: {
    id: string;
    name: string;
    minutesThisWeek: number;
    minutesToDate: number;
    budgetMinutes: number | null;
    burnPct: number | null;
    status: BudgetStatus;
  }[];
}

export const AT_RISK_PCT = 80;

export function weekBounds(weekStart: string): { start: string; end: string } {
  assertIsoDate('weekStart', weekStart);
  if (dayOfWeek(weekStart) !== 1) throw new DomainError('week_start_invalid', 'weekStart must be a Monday');
  return { start: weekStart, end: addDays(weekStart, 6) };
}

function statusFor(burnPct: number | null): BudgetStatus {
  if (burnPct == null) return 'no_budget';
  if (burnPct > 100) return 'over_budget';
  if (burnPct >= AT_RISK_PCT) return 'at_risk';
  return 'on_track';
}

export function buildWeeklyReport(input: {
  clientId: string;
  clientName: string;
  weekStart: string;
  projects: ReportProject[];
  entries: ReportEntry[];
}): WeeklyReport {
  const week = weekBounds(input.weekStart);
  const toDate = input.entries.filter((e) => e.date <= week.end);
  const inWeek = toDate.filter((e) => e.date >= week.start);

  const projects = input.projects.map((p) => {
    const minutesThisWeek = inWeek.filter((e) => e.projectId === p.id).reduce((s, e) => s + e.minutes, 0);
    const minutesToDate = toDate.filter((e) => e.projectId === p.id).reduce((s, e) => s + e.minutes, 0);
    const burnPct = p.budgetMinutes ? Math.round((minutesToDate / p.budgetMinutes) * 100) : null;
    return {
      id: p.id,
      name: p.name,
      minutesThisWeek,
      minutesToDate,
      budgetMinutes: p.budgetMinutes,
      burnPct,
      status: statusFor(burnPct),
    };
  });

  return {
    clientId: input.clientId,
    clientName: input.clientName,
    week,
    totals: {
      minutes: inWeek.reduce((s, e) => s + e.minutes, 0),
      billableMinutes: inWeek.filter((e) => e.billable).reduce((s, e) => s + e.minutes, 0),
    },
    projects,
  };
}

export interface Utilization {
  week: { start: string; end: string };
  people: {
    id: string;
    name: string;
    capacityMinutes: number;
    loggedMinutes: number;
    billableMinutes: number;
    utilizationPct: number | null;
  }[];
  teamUtilizationPct: number | null;
}

export function buildUtilization(input: {
  weekStart: string;
  team: { id: string; name: string; capacityMinutes: number }[];
  entries: ReportEntry[];
}): Utilization {
  const week = weekBounds(input.weekStart);
  const inWeek = input.entries.filter((e) => e.date >= week.start && e.date <= week.end);
  const people = input.team.map((m) => {
    const mine = inWeek.filter((e) => e.personId === m.id);
    const billableMinutes = mine.filter((e) => e.billable).reduce((s, e) => s + e.minutes, 0);
    return {
      id: m.id,
      name: m.name,
      capacityMinutes: m.capacityMinutes,
      loggedMinutes: mine.reduce((s, e) => s + e.minutes, 0),
      billableMinutes,
      utilizationPct: m.capacityMinutes > 0 ? Math.round((billableMinutes / m.capacityMinutes) * 100) : null,
    };
  });
  const capacity = people.reduce((s, p) => s + p.capacityMinutes, 0);
  const billable = people.reduce((s, p) => s + p.billableMinutes, 0);
  return { week, people, teamUtilizationPct: capacity > 0 ? Math.round((billable / capacity) * 100) : null };
}
