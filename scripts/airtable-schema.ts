/** Pure planner for scripts/setup-airtable.ts: desired schema + current base -> list of API calls. */

export interface FieldSpec {
  name: string;
  type: string;
  options?: Record<string, unknown> & { linkedTable?: string };
}
export interface TableSpec {
  name: string;
  fields: FieldSpec[];
}
export interface ExistingTable {
  id: string;
  name: string;
  fields: { name: string; type: string }[];
}

export type Action =
  | { kind: 'createTable'; table: string; fields: FieldSpec[] }
  | { kind: 'createField'; table: string; field: FieldSpec }
  | { kind: 'typeMismatch'; table: string; field: string; want: string; have: string };

const isLink = (f: FieldSpec) => f.type === 'multipleRecordLinks';

/**
 * Two passes, because a link field needs the other table's id:
 * 1. new tables with their plain fields (the first field becomes the primary field)
 * 2. every missing field, link fields included
 * Airtable cannot change a field type, so a mismatch is reported, never "fixed".
 */
export function planSchema(desired: TableSpec[], existing: ExistingTable[]): Action[] {
  const actions: Action[] = [];
  const have = new Map(existing.map((t) => [t.name, t]));

  for (const t of desired) {
    if (have.has(t.name)) continue;
    if (isLink(t.fields[0]!)) throw new Error(`${t.name}: the primary field cannot be a link`);
    actions.push({ kind: 'createTable', table: t.name, fields: t.fields.filter((f) => !isLink(f)) });
  }
  for (const t of desired) {
    const current = have.get(t.name);
    const fields = current ? new Map(current.fields.map((f) => [f.name, f.type])) : null;
    for (const f of t.fields) {
      if (!current) {
        if (isLink(f)) actions.push({ kind: 'createField', table: t.name, field: f });
        continue;
      }
      const type = fields!.get(f.name);
      if (type === undefined) actions.push({ kind: 'createField', table: t.name, field: f });
      else if (type !== f.type) actions.push({ kind: 'typeMismatch', table: t.name, field: f.name, want: f.type, have: type });
    }
  }
  return actions;
}

/** Swap linkedTable (a name, readable in the repo) for linkedTableId (what the API wants). */
export function toApiField(f: FieldSpec, tableIds: Map<string, string>): Record<string, unknown> {
  if (!isLink(f)) return { name: f.name, type: f.type, ...(f.options ? { options: f.options } : {}) };
  const id = tableIds.get(f.options?.linkedTable ?? '');
  if (!id) throw new Error(`Linked table ${f.options?.linkedTable} not found`);
  return { name: f.name, type: f.type, options: { linkedTableId: id } };
}
