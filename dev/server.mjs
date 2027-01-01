// Serveur d'essai : sert l'application et imite les routes Supabase qu'elle utilise, sur le vrai schéma SQL.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { makeDb } from './db.mjs';
const { db, as } = await makeDb(), files = new Map(), users = new Map();
const root = path.resolve(import.meta.dirname, '..'), port = +process.argv[2] || 4748;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let down = false;
const prod = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).headers[0].headers.map(h => [h.key, h.value])); // mêmes en-têtes qu'en ligne
const session = u => ({ access_token: ['e30', Buffer.from(JSON.stringify({ sub: u.id, exp: 4e9 })).toString('base64url'), 'x'].join('.'), token_type: 'bearer', expires_in: 36e5, expires_at: 4e9, refresh_token: 'r-' + u.id, user: { id: u.id, email: u.email, aud: 'authenticated' } });
http.createServer(async (q, r) => {
  const url = new URL(q.url, 'http://x'), p = url.pathname, chunks = [];
  for await (const c of q) chunks.push(c);
  const raw = Buffer.concat(chunks), json = () => JSON.parse(raw.toString() || '{}');
  const cors = { ...prod, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  const send = (code, body, type = 'application/json') => { r.writeHead(code, { ...cors, 'Content-Type': type, 'Cache-Control': 'no-store' }); r.end(Buffer.isBuffer(body) ? body : typeof body === 'string' ? body : JSON.stringify(body ?? null)); };
  if (q.method === 'OPTIONS') return send(200, '');
  if (p === '/lab/down') { down = url.searchParams.get('on') === '1'; return send(200, { down }); }
  if (down && /^\/(rest|auth|storage)/.test(p)) return q.socket.destroy();
  let uid = null; try { uid = JSON.parse(Buffer.from((q.headers.authorization || '').split('.')[1], 'base64url')).sub; } catch {}
  try {
    if (p === '/auth/v1/signup') { const { email, password } = json(); const u = { id: crypto.randomUUID(), email, password }; await db.query('insert into auth.users values ($1,$2)', [u.id, email]); users.set(email, u); return send(200, { id: u.id, email, aud: 'authenticated' }); }
    if (p === '/auth/v1/token') { const b = json(), u = b.email ? users.get(b.email) : [...users.values()].find(x => 'r-' + x.id === b.refresh_token); return u && (!b.email || u.password === b.password) ? send(200, session(u)) : send(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' }); }
    if (p === '/auth/v1/logout') return send(204, '');
    const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(p)?.[1];
    if (rpc === 'push_notes') return send(200, (await as(uid, 'select public.push_notes($1) r', [JSON.stringify(json().items)]))[0].r);
    if (rpc === 'pull_notes') return send(200, await as(uid, 'select * from public.pull_notes($1)', [json().since]));
    if (rpc === 'read_share') return send(200, (await as(uid, 'select public.read_share($1) r', [json().share]))[0]?.r ?? null);
    if (p === '/rest/v1/shares') {
      if (q.method === 'GET') return send(200, await as(uid, 'select note_id, token from public.shares'));
      if (q.method === 'POST') { await as(uid, 'insert into public.shares(note_id) values ($1)', [json().note_id]); return send(201, ''); }
      await as(uid, 'delete from public.shares where note_id=$1', [url.searchParams.get('note_id').slice(3)]); return send(204, '');
    }
    const obj = /^\/storage\/v1\/object\/images\/(.+)$/.exec(p)?.[1];
    if (obj && q.method === 'POST') { await as(uid, `insert into storage.objects values ('images',$1)`, [obj]); let b = raw, t = q.headers['content-type']; const m = /boundary=(.+)$/.exec(t); if (m) { const fd = await new Response(raw, { headers: { 'content-type': t } }).formData(); for (const v of fd.values()) if (v instanceof Blob) { b = Buffer.from(await v.arrayBuffer()); t = v.type; } } files.set(obj, { b, t }); return send(200, { Key: obj }); }
    if (obj) { const ok = (await as(uid, `select 1 from storage.objects where name=$1`, [obj])).length; return ok ? send(200, files.get(obj).b, files.get(obj).t) : send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' }); }
    if (p === '/config.js') return send(200, `const CLOUD = { url: location.origin, key: 'cle-de-test' };`, types['.js']);
    const f = path.join(root, path.normalize(p === '/' ? 'index.html' : p));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, 'absent', 'text/plain');
    send(200, fs.readFileSync(f), types[path.extname(f)] || 'text/plain');
  } catch (e) { send(400, { code: e.code, message: e.message }); }
}).on('upgrade', (_, s) => s.destroy()).listen(port, () => console.log('prêt sur ' + port));
