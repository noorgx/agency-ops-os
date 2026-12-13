import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { DomainError } from '../domain/errors.js';
import { NotFoundError } from '../app/reports.js';
import { AirtableBusyError } from '../adapters/airtable/client.js';

/** RFC 9457 problem details. The one error format of this API. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: { path: string; message: string }[];
}

export class HttpProblem extends Error {
  constructor(
    public readonly status: number,
    public readonly title: string,
    detail?: string,
  ) {
    super(detail ?? title);
  }
}

const TYPE = 'https://agency-ops-os.dev/problems/';

export function toProblem(err: unknown, req: FastifyRequest): Problem {
  const instance = req.url.split('?')[0];
  if (err instanceof ZodError) {
    return {
      type: `${TYPE}validation`,
      title: 'Invalid request',
      status: 400,
      instance,
      errors: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    };
  }
  if (err instanceof DomainError) {
    return { type: `${TYPE}${err.code}`, title: 'Business rule failed', status: 422, detail: err.message, instance };
  }
  if (err instanceof NotFoundError)
    return { type: `${TYPE}not-found`, title: 'Not found', status: 404, detail: err.message, instance };
  if (err instanceof AirtableBusyError) {
    return {
      type: `${TYPE}upstream-busy`,
      title: 'Upstream busy',
      status: 503,
      detail: 'Airtable is rate limited, retry shortly',
      instance,
    };
  }
  if (err instanceof HttpProblem) {
    return { type: `${TYPE}${err.status}`, title: err.title, status: err.status, detail: err.message, instance };
  }
  const fe = err as FastifyError;
  if (fe.statusCode && fe.statusCode < 500) {
    return {
      type: `${TYPE}${fe.statusCode}`,
      title: fe.code ?? 'Request error',
      status: fe.statusCode,
      detail: fe.message,
      instance,
    };
  }
  return { type: `${TYPE}internal`, title: 'Internal error', status: 500, instance };
}

export function sendProblem(reply: FastifyReply, p: Problem): FastifyReply {
  return reply.code(p.status).type('application/problem+json').send(p);
}
