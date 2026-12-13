import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planSchema, toApiField, type TableSpec } from '../../scripts/airtable-schema.js';
import { matchFormula } from '../support/fakes.js';
import { formulaString } from '../../src/adapters/airtable/client.js';

const desired = (
  JSON.parse(readFileSync(new URL('../../schema/airtable-base.json', import.meta.url), 'utf8')) as { tables: TableSpec[] }
).tables;

describe('planSchema', () => {
  it('creates every table, then the link fields, on an empty base', () => {
    const plan = planSchema(desired, []);
    const tables = plan.filter((a) => a.kind === 'createTable');
    expect(tables.map((a) => a.table)).toEqual(['Clients', 'Team', 'Projects', 'Invoices', 'Time Entries', 'Tasks']);
    for (const t of tables)
      if (t.kind === 'createTable') expect(t.fields.every((f) => f.type !== 'multipleRecordLinks')).toBe(true);
    const links = plan.filter((a) => a.kind === 'createField');
    expect(links).toHaveLength(7);
  });

  it('is empty when the base already matches', () => {
    const existing = desired.map((t, i) => ({
      id: `tbl${i}`,
      name: t.name,
      fields: t.fields.map((f) => ({ name: f.name, type: f.type })),
    }));
    expect(planSchema(desired, existing)).toEqual([]);
  });

  it('adds a missing field and reports a type mismatch', () => {
    const existing = desired.map((t, i) => ({
      id: `tbl${i}`,
      name: t.name,
      fields: t.fields.map((f) => ({ name: f.name, type: f.type })),
    }));
    existing[0]!.fields = existing[0]!.fields
      .filter((f) => f.name !== 'Notion Page')
      .map((f) => (f.name === 'Email' ? { ...f, type: 'singleLineText' } : f));
    expect(planSchema(desired, existing)).toEqual([
      { kind: 'typeMismatch', table: 'Clients', field: 'Email', want: 'email', have: 'singleLineText' },
      { kind: 'createField', table: 'Clients', field: { name: 'Notion Page', type: 'url' } },
    ]);
  });

  it('maps a link to the linked table id', () => {
    expect(
      toApiField(
        { name: 'Client', type: 'multipleRecordLinks', options: { linkedTable: 'Clients' } },
        new Map([['Clients', 'tblC']]),
      ),
    ).toEqual({
      name: 'Client',
      type: 'multipleRecordLinks',
      options: { linkedTableId: 'tblC' },
    });
  });
});

describe('formulaString', () => {
  it('escapes quotes so a value cannot break out of the formula', () => {
    const evil = "x' , TRUE()) & '";
    expect(matchFormula(`{Name} = ${formulaString(evil)}`, { Name: evil })).toBe(true);
    expect(matchFormula(`{Name} = ${formulaString(evil)}`, { Name: 'x' })).toBe(false);
  });
});
