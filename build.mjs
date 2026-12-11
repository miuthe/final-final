// Bundles the interface into static/. With --preview, builds a standalone page in preview/out/
// that runs the real service against a fake Jira, to look at the design without deploying.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const preview = process.argv.includes('--preview');
const out = preview ? 'preview/out' : 'static';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: ['ui/main.jsx'],
  bundle: true,
  minify: !preview,
  outfile: `${out}/main.js`,
  jsx: 'automatic',
  format: 'iife',
  target: 'es2021',
  define: { 'process.env.NODE_ENV': '"production"' },
  alias: preview ? { '@forge/bridge': './preview/bridge.js' } : {},
});
for (const f of [
  'index.html',
  'style.css',
  'paper.svg',
  'icon.svg',
  'fonts/gothic.ttf',
  'fonts/tight.ttf',
])
  cpSync(`ui/${f}`, `${out}/${f}`, { recursive: true });
