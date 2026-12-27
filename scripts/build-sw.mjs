// Atualiza a lista ASSETS e a VERSION do sw.js a partir dos arquivos do projeto.
// Execute sempre que adicionar/remover arquivos ou mudar a versão em js/version.js:
//   node scripts/build-sw.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [relative(ROOT, p).replace(/\\/g, '/')];
});
const version = readFileSync(join(ROOT, 'js/version.js'), 'utf8').match(/APP_VERSION = '([^']+)'/)[1];
const files = [
  './',
  'index.html', 'app.html', 'privacidade.html', 'termos.html', 'novidades.html', '404.html', 'manifest.webmanifest',
  ...walk(join(ROOT, 'css')),
  ...walk(join(ROOT, 'js')),
  ...walk(join(ROOT, 'assets')).filter((f) => !f.endsWith('.gitkeep') && !f.endsWith('.txt')),
];
const list = `const ASSETS = [\n${files.map((f) => `  '${f}',`).join('\n')}\n];`;
const swPath = join(ROOT, 'sw.js');
let sw = readFileSync(swPath, 'utf8');
sw = sw.replace(/const VERSION = '[^']+';/, `const VERSION = '${version}';`).replace(/const ASSETS = \[[\s\S]*?\];/, list);
writeFileSync(swPath, sw);
console.log(`sw.js atualizado: versão ${version}, ${files.length} arquivos no cache offline.`);
