// Define a URL pública do site (e, opcionalmente, e-mail/URL de feedback e repositório).
// Atualiza js/site-config.js e as metatags de compartilhamento (og:url, og:image, canonical).
//   node scripts/configure-site.mjs --url https://seu-usuario.github.io/FinControl
//   node scripts/configure-site.mjs --url https://fincontrol.pages.dev --email voce@exemplo.com --repo https://github.com/usuario/FinControl
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, cur, i, arr) => (cur.startsWith('--') ? [...acc, [cur.slice(2), arr[i + 1] ?? '']] : acc), []));
const valid = (u) => { try { return ['https:', 'http:'].includes(new URL(u).protocol); } catch { return false; } };
if (!args.url || !valid(args.url)) {
  console.error('Uso: node scripts/configure-site.mjs --url https://endereco-do-site [--email contato@exemplo.com] [--feedback https://...] [--repo https://github.com/...]');
  process.exit(1);
}
for (const k of ['feedback', 'repo']) if (args[k] && !valid(args[k])) { console.error(`--${k} precisa ser uma URL http(s).`); process.exit(1); }
if (args.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.email)) { console.error('--email inválido.'); process.exit(1); }

const url = args.url.replace(/\/+$/, '');
const cfgPath = join(ROOT, 'js/site-config.js');
let cfg = readFileSync(cfgPath, 'utf8');
const setField = (name, value) => { if (value !== undefined) cfg = cfg.replace(new RegExp(`(${name}: )'[^']*'`), `$1'${value.replace(/'/g, "\\'")}'`); };
setField('url', url);
setField('feedbackEmail', args.email);
setField('feedbackUrl', args.feedback);
setField('repoUrl', args.repo);
writeFileSync(cfgPath, cfg);

const prev = readFileSync(join(ROOT, 'index.html'), 'utf8').match(/<link rel="canonical" href="([^"]*?)\/"/)?.[1];
for (const page of ['index.html', 'privacidade.html', 'termos.html', 'novidades.html', '404.html']) {
  const p = join(ROOT, page);
  let html = readFileSync(p, 'utf8');
  if (prev) html = html.split(`${prev}/`).join(`${url}/`);
  writeFileSync(p, html);
}
console.log(`Site configurado para ${url}`);
