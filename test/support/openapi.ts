import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';

type Spec = {
  paths: Record<
    string,
    Record<string, { responses: Record<string, { $ref?: string; content?: Record<string, { schema: object }> }> }>
  >;
  components: { schemas: Record<string, object>; responses: Record<string, { content: Record<string, { schema: object }> }> };
};

export const spec = parse(readFileSync(new URL('../../openapi/openapi.yaml', import.meta.url), 'utf8')) as Spec;

const ajv = new Ajv2020.default({ strict: false, allErrors: true });
addFormats.default(ajv);
ajv.addSchema({ $id: 'spec', components: spec.components });

/** Validates a response body against the schema the spec gives for path + method + status. */
export function checkResponse(path: string, method: string, status: number, body: unknown): string[] {
  const op = spec.paths[path]?.[method.toLowerCase()];
  if (!op) return [`${method} ${path} is not in the spec`];
  let res = op.responses[String(status)];
  if (!res) return [`${status} is not documented for ${method} ${path}`];
  if (res.$ref) res = spec.components.responses[res.$ref.split('/').pop()!]!;
  const media = res.content ? Object.values(res.content)[0] : undefined;
  if (!media) return [];
  const schema = JSON.parse(JSON.stringify(media.schema).replaceAll('"#/components', '"spec#/components'));
  const validate = ajv.compile(schema);
  return validate(body) ? [] : (validate.errors ?? []).map((e) => `${e.instancePath} ${e.message}`);
}
