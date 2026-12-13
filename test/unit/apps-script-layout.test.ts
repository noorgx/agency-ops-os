import { describe, expect, it } from 'vitest';
import { reportRows, sheetName, utilizationRows, type WeeklyReportDto } from '../../apps-script/src/layout.js';

const report: WeeklyReportDto = {
  clientName: 'Acme: Studio',
  week: { start: '2026-12-07', end: '2026-12-13' },
  totals: { minutes: 510, billableMinutes: 450 },
  projects: [
    { name: 'Website', minutesThisWeek: 120, minutesToDate: 420, budgetMinutes: 600, burnPct: 70, status: 'on_track' },
    { name: 'SEO', minutesThisWeek: 330, minutesToDate: 330, budgetMinutes: 300, burnPct: 110, status: 'over_budget' },
    { name: 'Ads', minutesThisWeek: 60, minutesToDate: 60, budgetMinutes: null, burnPct: null, status: 'no_budget' },
  ],
};

describe('apps script layout', () => {
  it('names the tab without characters Sheets refuses', () => {
    expect(sheetName(report)).toBe('2026-12-07 Acme  Studio');
  });

  it('lays out the report in hours with a color per status', () => {
    const { rows, statusColors, header } = reportRows(report);
    expect(rows[2]).toEqual(['Hours this week', 8.5, 'Billable', 7.5, '', '']);
    expect(rows[header - 1]![0]).toBe('Project');
    expect(rows.slice(header)).toEqual([
      ['Website', 2, 7, 10, 70, 'On track'],
      ['SEO', 5.5, 5.5, 5, 110, 'Over budget'],
      ['Ads', 1, 1, '', '', 'No budget'],
    ]);
    expect(statusColors).toEqual(['#D3F9D8', '#FFE3E3', '#F1F3F5']);
    expect(new Set(rows.map((r) => r.length))).toEqual(new Set([6]));
  });

  it('lays out utilization with a team row', () => {
    const rows = utilizationRows({
      week: { start: '2026-12-07', end: '2026-12-13' },
      teamUtilizationPct: 50,
      people: [{ name: 'Sam', capacityMinutes: 2400, loggedMinutes: 2100, billableMinutes: 1800, utilizationPct: 75 }],
    });
    expect(rows).toEqual([
      ['Person', 'Capacity (h)', 'Logged (h)', 'Billable (h)', 'Utilization %'],
      ['Sam', 40, 35, 30, 75],
      ['Team', '', '', '', 50],
    ]);
  });
});
