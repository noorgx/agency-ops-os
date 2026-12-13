/**
 * Creates the Airtable base schema from schema/airtable-base.json. Safe to run again: it only adds
 * what is missing. Needs AIRTABLE_TOKEN (scopes schema.bases:read, schema.bases:write) and AIRTABLE_BASE_ID.
 *   npm run setup:airtable            apply
 *   npm run setup:airtable -- --dry   print the plan only
 */
import { readFileSync } from 'node:fs';
import { AirtableClient } from '../src/adapters/airtable/client.js';
import { planSchema, toApiField, type ExistingTable, type TableSpec } from './airtable-schema.js';

const token = process.env.AIRTABLE_TOKEN;
const baseId = process.env.AIRTABLE_BASE_ID;
if (!token || !baseId) throw new Error('Set AIRTABLE_TOKEN and AIRTABLE_BASE_ID');
const dry = process.argv.includes('--dry');

const desired = (
  JSON.parse(readFileSync(new URL('../schema/airtable-base.json', import.meta.url), 'utf8')) as { tables: TableSpec[] }
).tables;
const at = new AirtableClient({ token, baseId, apiUrl: process.env.AIRTABLE_API_URL });

const load = async () => ((await at.meta('GET', '/tables')) as { tables: ExistingTable[] }).tables;
const plan = planSchema(desired, await load());

for (const a of plan) {
  if (a.kind === 'typeMismatch') console.warn(`! ${a.table}.${a.field}: want ${a.want}, base has ${a.have} (change it by hand)`);
  else console.log(a.kind === 'createTable' ? `+ table ${a.table}` : `+ field ${a.table}.${a.field.name}`);
}
if (dry || plan.length === 0) {
  console.log(plan.length === 0 ? 'Base is up to date.' : 'Dry run, nothing changed.');
  process.exit(0);
}

const ids = new Map((await load()).map((t) => [t.name, t.id]));
for (const a of plan.filter((x) => x.kind === 'createTable')) {
  const res = (await at.meta('POST', '/tables', { name: a.table, fields: a.fields.map((f) => toApiField(f, ids)) })) as {
    id: string;
  };
  ids.set(a.table, res.id);
}
for (const a of plan) {
  if (a.kind !== 'createField') continue;
  await at.meta('POST', `/tables/${ids.get(a.table)}/fields`, toApiField(a.field, ids));
}
console.log(`Applied ${plan.filter((a) => a.kind !== 'typeMismatch').length} changes.`);
