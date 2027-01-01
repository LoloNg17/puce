// Mise à jour : un appareil resté sur une ancienne version doit toujours finir sur la nouvelle, sans page cassée.
import http from 'node:http'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import { chrome } from './browser.mjs';
const P = +process.env.PORT, port = P + 100, b = await chrome(P + 5000); let bad = 0;
const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : '→ ' + JSON.stringify(x)?.slice(0, 600)); };
const T = { js: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png' };
// version : 'neuf', un commit git, ou 'suivant' (le code actuel sous une autre empreinte) ; slow : page d'accueil lente ; off : réseau coupé
let version, slow = 0, off = false, mix = false;
const V = /const V = '(\w+)'/.exec(fs.readFileSync('sw.js', 'utf8'))[1];
const file = (f, v) => v === 'neuf' ? fs.readFileSync(f) : v === 'suivant' ? (/\.(js|html)$/.test(f) ? Buffer.from(fs.readFileSync(f, 'utf8').replaceAll(V, 'suivant99').replace("const el = (tag", "window.NEXT = 1;\nconst el = (tag")) : fs.readFileSync(f)) : execFileSync('git', ['show', v + ':' + f], { stdio: ['ignore', 'pipe', 'ignore'] });
const srv = http.createServer(async (q, r) => {
  if (off) return q.socket.destroy();
  const f = q.url.slice(1).split('?')[0] || 'index.html';
  if (f === 'config.js') { r.writeHead(200, { 'content-type': T.js }); return r.end('/* sans synchro */'); }
  if (f === 'index.html' && slow) await new Promise(z => setTimeout(z, slow));
  try { const d = file(f, mix && f === 'index.html' ? mix : version); r.writeHead(200, { 'content-type': T[f.split('.').pop()] || 'text/plain', 'cache-control': 'max-age=0, must-revalidate' }); r.end(d); } catch { r.writeHead(404); r.end(); }
}).listen(port);
const U = `http://localhost:${port}/`;
const good = d => d.run(`return typeof BUILD!=='undefined' && PAGE===BUILD && $('#plan').children.length===2 && $('#docs').textContent.includes('Inbox') && !document.querySelector('.broken')`);
const until = async (d, f = good) => { for (let i = 0; i < 140; i++) { try { if (await f(d)) return true; } catch {} await b.sleep(150); } return false; };
const open = async d => { await d.send('Page.navigate', { url: U + '?' + Math.random() }); await b.sleep(400); };
const sw = d => d.run(`await navigator.serviceWorker.ready; for(let i=0;i<40&&!navigator.serviceWorker.controller;i++) await new Promise(r=>setTimeout(r,100)); await new Promise(r=>setTimeout(r,500)); return (await caches.keys()).join()`);
const seen = d => d.run(`return $('#page').innerText + $('#docs').textContent`).catch(e => e.message);
try {
  for (const [name, commit] of [['avant la War Map', 'aa33540'], ['première War Map', 'd0cc1e2']]) for (const late of [0, 4500]) {
    version = commit; slow = 0; const d = await b.device(U); await until(d, x => x.run(`return $('#docs').textContent.includes('Inbox')`)); await sw(d);
    await d.run(`newDoc(); change(()=>{touch(cur).text='Ma note'}); await flush()`);
    version = 'neuf'; slow = late; await open(d); await b.sleep(late ? 3500 : 0);
    ok(`${name}, page ${late ? 'lente' : 'rapide'}`, await until(d), await seen(d)); ok('  notes gardées, rien en trop', await d.run(`return [...nodes.values()].filter(n=>n.up===ROOT&&n.text==='Ma note').length===1 && N(ROOT).kids.length===6`));
    slow = 0;
  }
  version = 'neuf'; const d = await b.device(U); ok('appareil neuf', await until(d)); ok('un seul lot en mémoire', (await sw(d)) === 'puce-' + V, await sw(d));
  off = true; await open(d); ok('ouverture sans réseau', await until(d), await seen(d)); off = false;
  version = 'suivant'; slow = 4500; await open(d); await b.sleep(3500); ok('mise à jour avec page lente : ancienne version entière', await until(d) && await d.run(`return !window.NEXT`), await seen(d));
  slow = 0; await sw(d); await open(d); ok('puis nouvelle version entière', await until(d) && await d.run(`return !!window.NEXT && BUILD==='suivant99'`), await seen(d));
  ok('nouveau lot installé', await until(d, x => x.run(`const r=await navigator.serviceWorker.ready; return !r.installing && !r.waiting && (await caches.keys()).includes('puce-suivant99') && !!(await caches.match('./', {cacheName:'puce-suivant99'}))`)), await sw(d));
  off = true; await open(d); ok('nouvelle version sans réseau', await until(d) && await d.run(`return !!window.NEXT`), await seen(d)); off = false;
  ok('aucune erreur', !b.logs.length, b.logs);
  // serveur bloqué sur un mélange : message clair, pas de boucle
  version = 'neuf'; mix = 'aa33540'; const e = await b.device('about:blank'); await e.send('Page.navigate', { url: U }); await b.sleep(2500);
  ok('mélange permanent : message, pas de page vide', await e.run(`return !!document.querySelector('.broken') && !document.querySelector('[data-do=new-doc]')`), await e.run(`return document.body.innerText`));
  mix = false; await e.run(`sessionStorage.clear(); document.querySelector('.solid').click()`).catch(() => {}); ok('puis tout revient', await until(e), await seen(e));
} catch (e) { bad++; console.log('ERREUR', e.message, b.logs); }
console.log(bad ? bad + ' échec(s)' : 'tout est bon'); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
