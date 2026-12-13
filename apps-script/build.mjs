// Bundles src/main.ts for Apps Script. Apps Script finds entry points only as top-level
// function declarations, so the bundle goes into a namespace and each export gets a stub.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const ENTRY_POINTS = ['doPost', 'refreshUtilization', 'onOpen', 'installTriggers'];
const here = new URL('.', import.meta.url);
mkdirSync(new URL('dist/', here), { recursive: true });

const out = await build({
  entryPoints: [new URL('src/main.ts', here).pathname.replace(/^\/([A-Z]:)/, '$1')],
  bundle: true,
  format: 'iife',
  globalName: 'Lib',
  target: 'es2020',
  write: false,
  legalComments: 'none',
});
const src = new TextDecoder().decode(out.outputFiles[0].contents);
for (const name of ENTRY_POINTS) if (!src.includes(name)) throw new Error(`entry point ${name} missing from bundle`);
const stubs = ENTRY_POINTS.map((n) => `function ${n}() { return Lib.${n}.apply(null, arguments); }`).join('\n');
writeFileSync(new URL('dist/Code.js', here), `${src}\n${stubs}\n`);
copyFileSync(new URL('appsscript.json', here), new URL('dist/appsscript.json', here));
console.log(`dist/Code.js ${readFileSync(new URL('dist/Code.js', here)).length} bytes, ${ENTRY_POINTS.length} entry points`);
