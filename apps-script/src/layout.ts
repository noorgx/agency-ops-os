/**
 * Pure layout code: report DTO -> sheet rows and colors. No Apps Script globals here,
 * so it runs under vitest. The numbers come from the API; nothing is recomputed.
 */

export interface WeeklyReportDto {
  clientName: string;
  week: { start: string; end: string };
  totals: { minutes: number; billableMinutes: number };
  projects: {
    name: string;
    minutesThisWeek: number;
    minutesToDate: number;
    budgetMinutes: number | null;
    burnPct: number | null;
    status: 'on_track' | 'at_risk' | 'over_budget' | 'no_budget';
  }[];
}

export interface UtilizationDto {
  week: { start: string; end: string };
  teamUtilizationPct: number | null;
  people: {
    name: string;
    capacityMinutes: number;
    loggedMinutes: number;
    billableMinutes: number;
    utilizationPct: number | null;
  }[];
}

export type Cell = string | number;

export const STATUS_LABEL = {
  on_track: 'On track',
  at_risk: 'At risk',
  over_budget: 'Over budget',
  no_budget: 'No budget',
} as const;
export const STATUS_COLOR = { on_track: '#D3F9D8', at_risk: '#FFF3BF', over_budget: '#FFE3E3', no_budget: '#F1F3F5' } as const;

const hours = (m: number | null): Cell => (m == null ? '' : Math.round((m / 60) * 100) / 100);

export function sheetName(r: WeeklyReportDto): string {
  // Sheet names: max 100 chars, no []:*?/\
  return `${r.week.start} ${r.clientName}`.replace(/[[\]:*?/\\]/g, ' ').slice(0, 100);
}

export function reportRows(r: WeeklyReportDto): { rows: Cell[][]; statusColors: string[]; header: number } {
  const rows: Cell[][] = [
    [`Weekly report: ${r.clientName}`, '', '', '', '', ''],
    [`${r.week.start} to ${r.week.end}`, '', '', '', '', ''],
    ['Hours this week', hours(r.totals.minutes), 'Billable', hours(r.totals.billableMinutes), '', ''],
    ['', '', '', '', '', ''],
    ['Project', 'This week (h)', 'To date (h)', 'Budget (h)', 'Burn %', 'Status'],
  ];
  const header = rows.length;
  const statusColors: string[] = [];
  for (const p of r.projects) {
    rows.push([
      p.name,
      hours(p.minutesThisWeek),
      hours(p.minutesToDate),
      hours(p.budgetMinutes),
      p.burnPct ?? '',
      STATUS_LABEL[p.status],
    ]);
    statusColors.push(STATUS_COLOR[p.status]);
  }
  return { rows, statusColors, header };
}

export function utilizationRows(u: UtilizationDto): Cell[][] {
  return [
    ['Person', 'Capacity (h)', 'Logged (h)', 'Billable (h)', 'Utilization %'],
    ...u.people.map((p) => [
      p.name,
      hours(p.capacityMinutes),
      hours(p.loggedMinutes),
      hours(p.billableMinutes),
      p.utilizationPct ?? '',
    ]),
    ['Team', '', '', '', u.teamUtilizationPct ?? ''],
  ];
}
