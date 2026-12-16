import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const match = index.match(/<script id="map-data" type="application\/json">([^<]+)<\/script>/);
if (!match) throw new Error('Dados das escolas não encontrados em index.html');

const schools = JSON.parse(match[1]);
const routes = {};
const used = new Set();
for (const school of schools) {
  const base = school.name.replace(/^E\.\s*M\.\s*/i, 'EM ').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  let slug = base;
  if (used.has(slug)) slug = `${base}-${school.id}`;
  used.add(slug);
  routes[school.id] = slug;
}

fs.writeFileSync(path.join(root, 'portal_assets', 'escolas_rotas.js'),
  `window.schoolRoutes = ${JSON.stringify(routes, null, 2)};\n`);

const routesRoot = path.join(root, 'escolas');
fs.mkdirSync(routesRoot, { recursive: true });
for (const entry of fs.readdirSync(routesRoot, { withFileTypes: true })) {
  if (entry.isDirectory() && !used.has(entry.name)) {
    const obsoletePage = path.join(routesRoot, entry.name, 'index.html');
    if (fs.existsSync(obsoletePage)) fs.rmSync(path.join(routesRoot, entry.name), { recursive: true });
  }
}
const page = index.replace('<head>', '<head>\n  <base href="../../">');
for (const school of schools) {
  const directory = path.join(routesRoot, routes[school.id]);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'index.html'), page);
}
console.log(`Geradas ${schools.length} páginas de escolas.`);
