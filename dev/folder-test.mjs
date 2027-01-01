// Dossiers : création, rangement à la souris et au menu, synchro, suppression, export.
import { chrome } from './browser.mjs';
const P = +process.env.PORT, U = `http://localhost:${P}/`, S = process.env.SHOTS, b = await chrome(P + 5000); let bad = 0;
const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : '→ ' + JSON.stringify(x)?.slice(0, 600)); };
const tree = d => d.run(`const T=i=>N(i).kids.filter(isDoc).map(k=>N(k).folder?[title(k),T(k)]:title(k).replace(/^\\P{L}+/u,'')); return JSON.stringify(T(ROOT))`);
const log = (d, k) => d.run(`$('#mail').value='essai@exemple.test'; $('#pass').value='mot-de-passe-fictif'; await account('${k}'); return state`);
const sync = async (...ds) => { for (const d of ds) await d.run(`await syncNow(); while(running) await new Promise(r=>setTimeout(r,20))`); };
const at = (d, t, k = .5) => d.run(`const r=[...document.querySelectorAll('#docs .doc')].find(x=>x.textContent.includes('${t}')).getBoundingClientRect(); return [r.left+70,r.top+r.height*${k}]`);
const mouse = (d, type, [x, y], buttons = 1) => d.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
const drag = async (d, a, t, k) => { const p = await at(d, a), q = await at(d, t, k); await mouse(d, 'mousePressed', p); for (let i = 1; i <= 6; i++) await mouse(d, 'mouseMoved', [p[0] + (q[0] - p[0]) * i / 6, p[1] + (q[1] - p[1]) * i / 6]); await mouse(d, 'mouseReleased', q, 0); await b.sleep(120); };
const menu = (d, t, label) => d.run(`[...document.querySelectorAll('#docs .item')].find(x=>x.textContent.includes('${t}')).querySelector('.more').click(); const m=[...document.querySelectorAll('#menu button')].find(x=>x.textContent==='${label}'); m.click(); return true`);
try {
  const pc = await b.device(U), tel = await b.device(U, true);
  await pc.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 760, deviceScaleFactor: 1, mobile: false });
  await log(pc, 'signup'); await log(pc, 'login'); await log(tel, 'login');
  await pc.run(`go(ROOT); document.querySelector('#side [data-do=new-folder]').click()`); ok('titre du dossier prêt à écrire', await pc.run(`return document.activeElement===ta&&isBox(cur)`));
  await pc.send('Input.insertText', { text: 'Travail' }); await pc.key('Enter'); ok('Entrée valide le nom', await pc.run(`return active===null&&N(cur).text==='Travail'&&!N(cur).kids.length`));
  await drag(pc, 'Scripts', 'Travail', .5); ok('document glissé dans le dossier', (await tree(pc)).endsWith('["Travail",["Scripts"]]]'), await tree(pc));
  await drag(pc, 'Projets', 'Scripts', .1); ok('glissé avant Scripts', (await tree(pc)).endsWith('["Travail",["Projets","Scripts"]]]'), await tree(pc));
  await drag(pc, 'Inbox', 'Découvrir', .1); ok('ordre changé', (await tree(pc)).startsWith('["Inbox","Découvrir'), await tree(pc));
  await menu(pc, 'Travail', 'Nouveau dossier ici'); await pc.send('Input.insertText', { text: 'Clients' }); await pc.run(`leave()`); ok('sous-dossier', (await tree(pc)).includes('["Clients",[]]'), await tree(pc));
  const t0 = await tree(pc); await drag(pc, 'Travail', 'Clients', .5); ok('dossier pas dans lui-même', await tree(pc) === t0);
  await menu(pc, 'Idées', 'Déplacer vers…'); ok('destinations', await pc.run(`return [...$('#hits').children].map(x=>x.firstChild.nextSibling?.textContent||x.textContent).length`) === 2);
  await pc.run(`$('#q').value='cli'; listHits(); takeHit(0)`); ok('rangé par le menu', (await tree(pc)).includes('["Clients",["Idées et réflexions"]]'), await tree(pc));
  await pc.run(`go(N(ROOT).kids.find(i=>N(i).folder))`); await pc.shot(S + '/f1.png');
  ok('page du dossier', await pc.run(`return document.querySelectorAll('#box .doc').length===3 && !document.querySelectorAll('#list .node').length`));
  await sync(pc, tel); ok('identique sur le téléphone', await tree(pc) === await tree(tel), await tree(tel));
  await tel.run(`document.body.classList.add('side-open')`); await b.sleep(300); await tel.tapOn('#docs .item:last-child .more'); await tel.shot(S + '/f2.png'); ok('menu au doigt visible', await tel.run(`const r=$('#menu').getBoundingClientRect(); return !$('#menu').hidden && document.elementFromPoint(r.left+20,r.top+20).closest('#menu')!==null`)); await tel.run(`hidePops()`);
  await tel.run(`newDoc(${`[...nodes.values()].find(n=>n.text==='Clients').id`}); change(()=>{touch(cur).text='Ajout téléphone'})`);
  await menu(pc, 'Scripts', 'Supprimer'); await pc.run(`return 1`); await sync(pc, tel, pc); ok('ajout et suppression croisés', await tree(pc) === await tree(tel) && (await tree(pc)).includes('Ajout téléphone') && !(await tree(pc)).includes('Scripts'), await tree(pc));
  await pc.run(`const t=[...nodes.values()].find(n=>n.text==='Travail').id; twist(t,true)`); ok('replié', !(await pc.run(`return $('#docs').textContent`)).includes('Clients')); await pc.run(`document.querySelector('.twist').click()`); ok('déplié', (await pc.run(`return $('#docs').textContent`)).includes('Clients'));
  const o = await pc.run(`return JSON.stringify(fromOpml(toOpml(),'x').map(function f(s){return s.folder?[s.text,s.kids.map(f)]:s.text.replace(/^\\P{L}+/u,'')}))`); ok('export OPML', o === await tree(pc), o);
  const b4 = await tree(pc); await menu(pc, 'Travail', 'Supprimer'); await b.sleep(100); ok('confirmation', (await pc.run(`return $('#ask').open&&$('#ask p').textContent`)) === 'Supprimer le dossier « Travail » et ses 3 documents ?', await pc.run(`return $('#ask p').textContent`));
  await pc.run(`$('#ask .solid').click()`); await b.sleep(150); ok('supprimé', !(await tree(pc)).includes('Travail')); await pc.run(`undo()`); ok('annulé', await tree(pc) === b4, await tree(pc));
  const link = await pc.run(`openShare([...nodes.values()].find(n=>n.text==='Travail').id); await setShare(true); return $('#link').value`), ami = await b.device(link); ok('dossier partagé lisible', await ami.run(`const n=document.querySelectorAll('#box .doc').length; [...document.querySelectorAll('#box .doc')].find(x=>x.textContent.includes('Projets')).click(); return n===2 && title(cur).includes('Projets')`), await ami.run(`return $('#page').innerText`));
  // appareil resté sur l'ancienne version : il a reçu les notes sans l'information « dossier »
  await pc.run(`await setShare(false); await syncNow()`); await sync(tel);
  await tel.run(`await flush(); nodes.forEach((n,id)=>{delete n.folder; dirty.add(id)}); base.forEach((x,id)=>{if(x.n) delete x.n.folder; dirtyBase.add(id)}); await flush(); const t=db.transaction('meta','readwrite'); t.objectStore('meta').delete('format'); await finished(t)`);
  await tel.reload(); await sync(tel, pc, tel); ok('dossiers retrouvés après mise à jour', await tree(tel) === await tree(pc) && (await tree(tel)).includes('["Travail"'), [await tree(tel), await tree(pc)]);
  ok('aucune erreur', !b.logs.length, b.logs);
} catch (e) { bad++; console.log('ERREUR', e.message); }
console.log(bad ? bad + ' échec(s)' : 'tout est bon'); await b.close(); process.exit(bad ? 1 : 0);
