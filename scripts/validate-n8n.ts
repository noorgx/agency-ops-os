/**
 * Static checks on n8n/workflows/*.json. CI also imports them into a real n8n container.
 * - unique node names, every connection points at a real node
 * - exactly one trigger per workflow
 * - credentials are references only, no secrets or hard-coded hosts in the file
 */
import { readdirSync, readFileSync } from 'node:fs';

type Wf = {
  name: string;
  nodes: { name: string; type: string; credentials?: Record<string, object> }[];
  connections: Record<string, { main: { node: string }[][] }>;
};

const SECRET =
  /(sk_(test|live)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+|pat[A-Za-z0-9]{14}\.[a-f0-9]+|ntn_[A-Za-z0-9]+|Bearer [A-Za-z0-9]{12,})/;
const HOST = /https?:\/\/(?!\{\{)[a-z0-9.-]+\.(com|io|dev|net|app)\b/i;

export function validateWorkflow(file: string, raw: string): string[] {
  const errs: string[] = [];
  const wf = JSON.parse(raw) as Wf;
  const names = new Set<string>();
  for (const n of wf.nodes) {
    if (names.has(n.name)) errs.push(`${file}: duplicate node name ${n.name}`);
    names.add(n.name);
    for (const [type, ref] of Object.entries(n.credentials ?? {})) {
      const keys = Object.keys(ref).sort().join(',');
      if (keys !== 'id,name') errs.push(`${file}: ${n.name} credential ${type} must hold only id and name`);
    }
  }
  for (const [from, out] of Object.entries(wf.connections)) {
    if (!names.has(from)) errs.push(`${file}: connection from unknown node ${from}`);
    for (const branch of out.main)
      for (const c of branch) if (!names.has(c.node)) errs.push(`${file}: connection to unknown node ${c.node}`);
  }
  const triggers = wf.nodes.filter((n) => /Trigger$/.test(n.type));
  if (triggers.length !== 1) errs.push(`${file}: expected one trigger, found ${triggers.length}`);
  if (SECRET.test(raw)) errs.push(`${file}: looks like it contains a secret`);
  if (HOST.test(raw)) errs.push(`${file}: hard-coded host, use an $env value`);
  return errs;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('validate-n8n.ts')) {
  const dir = new URL('../n8n/workflows/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  const errs = files.flatMap((f) => validateWorkflow(f, readFileSync(new URL(f, dir), 'utf8')));
  for (const e of errs) console.error(e);
  console.log(`${files.length} workflows checked, ${errs.length} problems`);
  process.exit(errs.length ? 1 : 0);
}
