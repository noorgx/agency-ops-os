import { describe, expect, it } from 'vitest';
import { buildUtilization, buildWeeklyReport, weekBounds } from '../../src/domain/reporting.js';
import { DomainError } from '../../src/domain/errors.js';

describe('weekBounds', () => {
  it('returns Monday to Sunday', () => {
    expect(weekBounds('2026-12-07')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
  });
  it('refuses a week start that is not a Monday', () => {
    expect(() => weekBounds('2026-12-08')).toThrow(DomainError);
  });
});

describe('buildWeeklyReport', () => {
  const projects = [
    { id: 'p1', name: 'Website', budgetMinutes: 600 },
    { id: 'p2', name: 'SEO', budgetMinutes: 300 },
    { id: 'p3', name: 'Ads', budgetMinutes: null },
  ];
  const entries = [
    { projectId: 'p1', personId: 'u1', date: '2026-11-20', minutes: 300, billable: true },
    { projectId: 'p1', personId: 'u1', date: '2026-12-08', minutes: 120, billable: true },
    { projectId: 'p2', personId: 'u2', date: '2026-12-09', minutes: 330, billable: true },
    { projectId: 'p3', personId: 'u2', date: '2026-12-10', minutes: 60, billable: false },
  ];

  it('sums the week and the budget burn to date', () => {
    const r = buildWeeklyReport({ clientId: 'c1', clientName: 'Acme', weekStart: '2026-12-07', projects, entries });
    expect(r.week).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(r.totals).toEqual({ minutes: 510, billableMinutes: 450 });
    expect(r.projects).toEqual([
      {
        id: 'p1',
        name: 'Website',
        minutesThisWeek: 120,
        minutesToDate: 420,
        budgetMinutes: 600,
        burnPct: 70,
        status: 'on_track',
      },
      {
        id: 'p2',
        name: 'SEO',
        minutesThisWeek: 330,
        minutesToDate: 330,
        budgetMinutes: 300,
        burnPct: 110,
        status: 'over_budget',
      },
      { id: 'p3', name: 'Ads', minutesThisWeek: 60, minutesToDate: 60, budgetMinutes: null, burnPct: null, status: 'no_budget' },
    ]);
  });

  it('flags 80 percent burn as at risk', () => {
    const r = buildWeeklyReport({
      clientId: 'c1',
      clientName: 'Acme',
      weekStart: '2026-12-07',
      projects: [{ id: 'p1', name: 'Website', budgetMinutes: 100 }],
      entries: [{ projectId: 'p1', personId: 'u1', date: '2026-12-07', minutes: 80, billable: true }],
    });
    expect(r.projects[0]!.status).toBe('at_risk');
  });

  it('ignores entries after the week', () => {
    const r = buildWeeklyReport({
      clientId: 'c1',
      clientName: 'Acme',
      weekStart: '2026-12-07',
      projects: [{ id: 'p1', name: 'Website', budgetMinutes: 100 }],
      entries: [{ projectId: 'p1', personId: 'u1', date: '2026-12-14', minutes: 80, billable: true }],
    });
    expect(r.projects[0]!.minutesToDate).toBe(0);
  });
});

describe('buildUtilization', () => {
  it('divides billable minutes by capacity per person', () => {
    const u = buildUtilization({
      weekStart: '2026-12-07',
      team: [
        { id: 'u1', name: 'Sam', capacityMinutes: 2_400 },
        { id: 'u2', name: 'Lee', capacityMinutes: 1_200 },
        { id: 'u3', name: 'Kai', capacityMinutes: 0 },
      ],
      entries: [
        { projectId: 'p1', personId: 'u1', date: '2026-12-08', minutes: 1_800, billable: true },
        { projectId: 'p1', personId: 'u1', date: '2026-12-08', minutes: 300, billable: false },
        { projectId: 'p1', personId: 'u2', date: '2026-12-01', minutes: 600, billable: true },
      ],
    });
    expect(u.people).toEqual([
      { id: 'u1', name: 'Sam', capacityMinutes: 2_400, loggedMinutes: 2_100, billableMinutes: 1_800, utilizationPct: 75 },
      { id: 'u2', name: 'Lee', capacityMinutes: 1_200, loggedMinutes: 0, billableMinutes: 0, utilizationPct: 0 },
      { id: 'u3', name: 'Kai', capacityMinutes: 0, loggedMinutes: 0, billableMinutes: 0, utilizationPct: null },
    ]);
    expect(u.teamUtilizationPct).toBe(50);
  });
});
