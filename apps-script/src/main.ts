/**
 * Google Apps Script entry points. Built by build.mjs into dist/Code.js, pushed with clasp.
 * Script properties (Project settings > Script properties):
 *   OPS_API_URL, OPS_REPORTER_KEY  reporter-role key for the utilization pull
 *   WEBHOOK_TOKEN                  shared secret n8n sends in the POST body
 */
import { reportRows, sheetName, utilizationRows, type UtilizationDto, type WeeklyReportDto } from './layout.js';

const props = () => PropertiesService.getScriptProperties();

function json(body: object): GoogleAppsScript.Content.TextOutput {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

/** Web app endpoint called by n8n: write the report tab, export it as PDF, email the client. */
export function doPost(e: GoogleAppsScript.Events.DoPost): GoogleAppsScript.Content.TextOutput {
  const body = JSON.parse(e.postData.contents) as { token: string; sendTo: string; report: WeeklyReportDto };
  if (body.token !== props().getProperty('WEBHOOK_TOKEN')) return json({ ok: false, error: 'unauthorized' });

  const lock = LockService.getScriptLock();
  lock.waitLock(30_000); // one writer at a time on the spreadsheet
  try {
    const ss = SpreadsheetApp.getActive();
    const name = sheetName(body.report);
    const sheet = ss.getSheetByName(name) ?? ss.insertSheet(name); // re-run overwrites, never duplicates
    sheet.clear();
    const { rows, statusColors, header } = reportRows(body.report);
    sheet.getRange(1, 1, rows.length, rows[0]!.length).setValues(rows);
    sheet.getRange(1, 1).setFontSize(14).setFontWeight('bold');
    sheet.getRange(header, 1, 1, 6).setFontWeight('bold').setBackground('#E9ECEF');
    statusColors.forEach((color, i) => sheet.getRange(header + 1 + i, 6).setBackground(color));
    sheet.autoResizeColumns(1, 6);
    SpreadsheetApp.flush();

    const pdf = exportPdf(ss.getId(), sheet.getSheetId(), `${name}.pdf`);
    MailApp.sendEmail({
      to: body.sendTo,
      subject: `Weekly report ${body.report.week.start}: ${body.report.clientName}`,
      body: `Hi,\n\nAttached is your report for ${body.report.week.start} to ${body.report.week.end}.\n`,
      attachments: [pdf],
    });
    return json({ ok: true, sheet: name });
  } finally {
    lock.releaseLock();
  }
}

function exportPdf(spreadsheetId: string, gid: number, fileName: string): GoogleAppsScript.Base.Blob {
  const url =
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=pdf&gid=${gid}` +
    '&portrait=false&fitw=true&gridlines=false&printtitle=false&sheetnames=false';
  const res = UrlFetchApp.fetch(url, { headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` } });
  return res.getBlob().setName(fileName);
}

/** Time-driven trigger (Mondays): pull utilization from the API, write the Utilization tab and chart. */
export function refreshUtilization(): void {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7);
  const weekStart = d.toISOString().slice(0, 10);
  const res = UrlFetchApp.fetch(`${props().getProperty('OPS_API_URL')}/v1/reports/utilization?weekStart=${weekStart}`, {
    headers: { Authorization: `Bearer ${props().getProperty('OPS_REPORTER_KEY')}` },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error(`Ops API ${res.getResponseCode()}: ${res.getContentText().slice(0, 200)}`);
  const u = JSON.parse(res.getContentText()) as UtilizationDto;

  const ss = SpreadsheetApp.getActive();
  const sheet = ss.getSheetByName('Utilization') ?? ss.insertSheet('Utilization');
  sheet.clear();
  sheet.getCharts().forEach((c) => sheet.removeChart(c));
  const rows = utilizationRows(u);
  sheet.getRange(1, 1, rows.length, rows[0]!.length).setValues(rows);
  sheet.getRange(1, 1, 1, rows[0]!.length).setFontWeight('bold').setBackground('#E9ECEF');
  sheet.insertChart(
    sheet
      .newChart()
      .asBarChart()
      .addRange(sheet.getRange(1, 1, rows.length - 1, 1))
      .addRange(sheet.getRange(1, 5, rows.length - 1, 1))
      .setOption('title', `Utilization, week of ${weekStart}`)
      .setOption('legend', { position: 'none' })
      .setPosition(2, 7, 0, 0)
      .build(),
  );
}

export function onOpen(): void {
  SpreadsheetApp.getUi().createMenu('Agency ops').addItem('Refresh utilization', 'refreshUtilization').addToUi();
}

/** Run once from the editor: installs the Monday 08:00 trigger. Safe to run again. */
export function installTriggers(): void {
  for (const t of ScriptApp.getProjectTriggers()) if (t.getHandlerFunction() === 'refreshUtilization') ScriptApp.deleteTrigger(t);
  ScriptApp.newTrigger('refreshUtilization').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
}
