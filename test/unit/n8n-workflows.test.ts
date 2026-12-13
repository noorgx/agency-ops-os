import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateWorkflow } from '../../scripts/validate-n8n.js';

const dir = new URL('../../n8n/workflows/', import.meta.url);

describe('n8n workflows', () => {
  it('all pass the static checks', () => {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      expect(validateWorkflow(f, readFileSync(new URL(f, dir), 'utf8'))).toEqual([]);
    }
  });

  it('catches a dangling connection, a pasted secret and a raw credential', () => {
    const bad = JSON.stringify({
      name: 'bad',
      nodes: [
        { name: 'T', type: 'n8n-nodes-base.scheduleTrigger', parameters: { note: 'sk_live_abc123' } },
        { name: 'H', type: 'n8n-nodes-base.httpRequest', credentials: { httpHeaderAuth: { id: '1', name: 'x', value: 'k' } } },
      ],
      connections: { T: { main: [[{ node: 'Missing' }]] } },
    });
    const errs = validateWorkflow('bad.json', bad);
    expect(errs).toHaveLength(3);
  });
});
