// Inscrit la même empreinte de version dans la page, app.js et sw.js. Lancé par run.sh ; à refaire avant chaque publication.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
const marks = { 'index.html': /(\?v=)\w+/g, 'app.js': /(const BUILD = ')\w+/, 'sw.js': /(const V = ')\w+/ };
const h = createHash('sha256');
for (const f of ['index.html', 'style.css', 'app.js', 'map.js', 'sync.js', 'config.js', 'vendor/supabase.js', 'sw.js']) h.update((marks[f] ? read(f).replace(marks[f], '$1') : read(f)).replace(/\r\n/g, '\n'));
const v = h.digest('hex').slice(0, 10);
for (const [f, rx] of Object.entries(marks)) { const a = read(f), b = a.replace(rx, '$1' + v); if (a !== b) fs.writeFileSync(path.join(root, f), b); }
console.log('version ' + v);
