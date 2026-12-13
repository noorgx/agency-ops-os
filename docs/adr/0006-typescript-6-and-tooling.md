# 6. Runtime and tooling versions

Date: 2026-12-13. Status: accepted.

| Choice | Version | Why |
|---|---|---|
| Node | 22 LTS | pg-boss 12 needs >= 22.12 |
| TypeScript | 6.0 | typescript-eslint 8 supports < 6.1; TS 7 (native) waits for lint support |
| Fastify | 5 | Schema-first, fast, built-in request ids |
| zod | 4 | DTO validation at the edge |
| Vitest + Testcontainers | 5 / 12 | Real Postgres and stripe-mock in tests |
| Apps Script | V8 + esbuild bundle | clasp 3 no longer compiles TypeScript |

Revisit TypeScript 7 when typescript-eslint supports it.
