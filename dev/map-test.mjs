// War Map : année, mois, jours, objectifs, périodes, garde-fous, synchro et partage.
import { chrome } from './browser.mjs';
const P = +process.env.PORT, U = `http://localhost:${P}/`, S = process.env.SHOTS, b = await chrome(P + 5000); let bad = 0;
const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : '→ ' + JSON.stringify(x)?.slice(0, 600)); };
const log = (d, k) => d.run(`$('#mail').value='essai@exemple.test'; $('#pass').value='mot-de-passe-fictif'; await account('${k}'); return state`);
const sync = async (...ds) => { for (const d of ds) await d.run(`await syncNow(); while(running) await new Promise(r=>setTimeout(r,20))`); };
const click = (d, s) => d.run(`document.querySelector(${JSON.stringify(s)}).click()`);
const type = async (d, t) => { await d.insert(t); await b.sleep(30); };
const dump = d => d.run(`const T=i=>[i.startsWith('map-')?i:'',N(i).text,N(i).done,N(i).kids.map(T)]; return JSON.stringify(T(ROOT))`);
const y = new Date().getFullYear(), m = 'map-' + y;
// aucune puce ne doit finir hors des endroits affichés
const clean = d => d.run(`const M='${m}'; return N(M).kids.every(isFixed) && N(M+'-j').kids.every(isDay) && periods(M).length===N(M+'-p').kids.length && N(ROOT).kids.filter(isMap).length===1 && heal().length===0`);
try {
  const pc = await b.device(U), tel = await b.device(U, true);
  await pc.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 900, deviceScaleFactor: 1, mobile: false });
  ok('rien de créé sans demande', await pc.run(`return ![...nodes.keys()].some(isMap) && $('#plan').textContent`) === `Aujourd'huiWar Map ${y}`);
  await log(pc, 'signup'); await log(pc, 'login'); await log(tel, 'login');
  await click(pc, '#plan .item:last-child .doc'); ok('année ouverte', await pc.run(`return cur==='${m}' && document.querySelectorAll('.mini').length===12 && document.querySelectorAll('#list > .node').length===4`));
  ok('absente des documents', !(await pc.run(`return $('#docs').textContent`)).includes('War Map'));
  // objectifs de trimestre, saisis sur place
  await click(pc, `[data-goal="${m}-q1"]`); ok('objectif prêt à écrire', await pc.run(`return document.activeElement===ta && N(active).up==='${m}-q1'`));
  await type(pc, 'Finir mon mémoire'); await pc.key('Enter'); await type(pc, 'Signer deux clients'); await pc.key('Enter'); await pc.key('Enter'); await pc.key('Tab', 'Tab', 9);
  ok('objectifs au bon endroit', await pc.run(`return N('${m}-q1').kids.map(i=>N(i).text).filter(Boolean).join()`) === 'Finir mon mémoire,Signer deux clients'); ok('structure intacte', await clean(pc));
  await pc.run(`leave()`); await click(pc, `[data-goal="${m}-q2"]`); await type(pc, 'Objectif T2'); await pc.run(`ta.setSelectionRange(0,0)`); await pc.key('Backspace', 'Backspace', 8);
  ok('retour arrière ne fusionne pas deux trimestres', await pc.run(`return N('${m}-q2').kids.length===1 && N(N('${m}-q2').kids[0]).text==='Objectif T2'`));
  await pc.run(`const id='${m}-q2'; edit(id); drop([id]); indent([id]); check([id]); shift([id],-1); moveTo([id]); active=null; ta.blur(); sel={a:id,b:'${m}-q1'}; render()`); await pc.key('Delete', 'Delete', 46); ok('un trimestre ne se supprime pas', await pc.run(`sel=null; render(); return quarters(cur).length===4 && active!=='${m}-q2' && !$('#palette').open`)); ok('structure intacte 2', await clean(pc));
  // périodes
  await pc.run(`leave(); document.querySelector('[data-span=""]').click(); $('#p-name').value='Mémoire'; $('#p-from').value='${y}-01-09'; $('#p-to').value='${y}-01-02'; $('[name=p-col][value=r]').checked=true; $('#period .solid').click()`);
  ok('période colorée, dates remises en ordre', await pc.run(`const p=periods(cur)[0]; return p.from+p.to+p.col+document.querySelectorAll('.mini .on').length`) === `${m}-01-02${m}-01-09r8`, await pc.run(`return N('${m}-p').kids.map(i=>N(i).text)`));
  await pc.run(`document.querySelector('.span').click(); $('#p-name').value='==Mémoire=='; $('#p-to').value='${y}-02-10'; $('#period .solid').click()`); ok('période modifiée', await pc.run(`return document.querySelectorAll('.mini .on').length+periods(cur)[0].name`) === '40Mémoire', await pc.run(`return N('${m}-p').kids.map(i=>N(i).text)`));
  await pc.run(`change(()=>{fromSpec({text:'=={v}Lancement== 12/01 au 20/01'},'${m}-p'); fromSpec({text:'==Vacances== 15/07 au 05/08'},'${m}-p')})`);
  await pc.shot(S + '/m1.png');
  // mois
  await click(pc, '.mini'); ok('mois ouvert', await pc.run(`return cur==='${m}-01' && document.querySelectorAll('.cell').length===31 && $('#goals').hidden===false`));
  ok('premier jour bien placé', await pc.run(`return document.querySelectorAll('.void').length`) === (new Date(y, 0, 1).getDay() + 6) % 7);
  await click(pc, '#add'); await type(pc, 'Réaliser 5 appels clients'); await pc.run(`leave()`);
  // jour
  await click(pc, `.cell[data-day="${m}-01-05"]`); ok('jour prêt à écrire', await pc.run(`return cur==='${m}-01-05' && document.activeElement===ta && /^\\D+ 5 janvier ${y}$/.test($('#title .text').textContent)`), await pc.run(`return [cur,$('#title .text').textContent]`));
  await type(pc, 'Plan détaillé du mémoire'); await pc.key('Enter'); await type(pc, 'Appeler Paul'); await pc.run(`check([active]); leave()`);
  ok('chemin du jour', await pc.run(`return $('#crumbs').textContent`) === `Mes notesWar Map ${y}Janvier ${y}`, await pc.run(`return $('#crumbs').textContent`)); await pc.shot(S + '/m2.png');
  await pc.run(`up()`); ok('remonter mène au mois', await pc.run(`return cur`) === m + '-01'); ok('aperçu du jour', await pc.run(`return document.querySelector('[data-day="${m}-01-05"] .notes').textContent`) === 'Plan détaillé du mémoireAppeler Paul'); await pc.shot(S + '/m3.png');
  await pc.run(`openMap('${m}-12-31'); document.querySelector('#tools .jump:last-child').click()`); ok('passage à l\'année suivante', await pc.run(`return cur`) === `map-${y + 1}-01-01`); await pc.run(`active=null; go(ROOT); drop(['map-${y + 1}'])`);
  ok('suppression d\'une année', await pc.run(`return [...nodes.keys()].filter(i=>i.startsWith('map-${y + 1}')).length`) === 0); await pc.run(`undo()`); ok('annulée', await pc.run(`return !!N('map-${y + 1}-01-01')`)); await pc.run(`redo(); render()`);
  ok('racine sans War Map en double', !(await pc.run(`go(ROOT); return $('#box').textContent`)).includes('War Map'));
  // recherche, lien
  await pc.run(`search('appeler paul'); takeHit(0)`); ok('recherche vers le jour', await pc.run(`return cur`) === m + '-01-05'); ok('rangements invisibles', await pc.run(`return find('periodes').length+find('jours').filter(isStore).length`) === 0);
  await pc.run(`go(N(ROOT).kids.find(i=>title(i).includes('Scripts'))); edit(N(cur).kids[0]); ta.value='Voir [[Janvier'; ta.dispatchEvent(new Event('input')); ta.setSelectionRange(99,99); suggest(); accept(0); leave(); document.querySelector('a.ref').click()`); ok('lien vers un mois', await pc.run(`return cur`) === m + '-01', await pc.run(`return cur`));
  // déplacer un document avec le reste intact
  await pc.run(`const id=N('${m}-01-05').kids[0]; go('${m}-01-05'); moveTo([id]); const h=pal.hits; window.__bad=h.some(i=>isMap(i)||isStore(i)); $('#q').value='fevrier'; listHits(); takeHit(0)`); ok('puce déplacée vers un mois', await pc.run(`return !window.__bad && N(N('${m}-02').kids[0])?.text`) === 'Plan détaillé du mémoire'); await pc.run(`undo()`); ok('structure intacte 3', await clean(pc));
  // synchro : même jour écrit des deux côtés sans s'être parlé
  await tel.run(`openMap('${m}-01-05'); ta.value='Depuis le téléphone'; ta.dispatchEvent(new Event('input')); leave(); openMap('${m}'); addTo('${m}-q1'); ta.value='Objectif du téléphone'; ta.dispatchEvent(new Event('input')); leave()`);
  await sync(pc, tel, pc, tel); ok('deux appareils identiques', await dump(pc) === await dump(tel), [await dump(pc), await dump(tel)]);
  const t = await dump(pc); ok('rien de perdu, rien en double', ['Depuis le téléphone', 'Appeler Paul', 'Objectif du téléphone', 'Finir mon mémoire', `"${m}-01-05"`, `"${m}-q1"`].every(x => t.split(x).length === 2), t); ok('structure intacte 4', await clean(pc) && await clean(tel));
  // téléphone
  await tel.shot(S + '/m4.png'); await tel.run(`go('${m}-01')`); await tel.shot(S + '/m5.png'); ok('pas de débordement', await tel.run(`return $('#main').scrollWidth<=$('#main').clientWidth`));
  await tel.run(`openMap(thisDay())`); await b.sleep(150); ok('aujourd\'hui au doigt', await tel.run(`return cur===thisDay() && document.activeElement===ta`)); await tel.shot(S + '/m6.png');
  await tel.run(`leave(); go('${m}'); document.querySelector('[data-span=""]').click()`); await b.sleep(150); await tel.shot(S + '/m7.png'); await tel.run(`$('#period').close()`);
  // glisser un objectif
  const at = (d, id) => d.run(`const r=rows.get('${id}').node.querySelector('.dot').getBoundingClientRect(); return [r.left+12,r.top+12]`);
  await pc.run(`go('${m}')`); const [g1, g2] = await pc.run(`return [N('${m}-q1').kids[0],N('${m}-q2').kids[0]]`), p = await at(pc, g1), q = await at(pc, g2); const mouse = (type, [x, y], buttons = 1) => pc.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  await mouse('mousePressed', p); for (let i = 1; i <= 6; i++) await mouse('mouseMoved', [p[0], p[1] + (q[1] + 9 - p[1]) * i / 6]); await mouse('mouseReleased', [p[0], q[1] + 9], 0); await b.sleep(120);
  ok('objectif glissé vers T2', await pc.run(`return N('${m}-q2').kids.includes('${g1}') && N('${g1}').up==='${m}-q2'`)); await pc.run(`undo()`);
  await mouse('mousePressed', p); for (let i = 1; i <= 6; i++) await mouse('mouseMoved', [p[0], p[1] + (70 - p[1]) * i / 6]); await mouse('mouseReleased', [p[0], 70], 0); await b.sleep(120); ok('structure intacte 5', await clean(pc));
  await pc.run(`paintTheme('dark')`); await pc.shot(S + '/m8.png'); await pc.run(`paintTheme('light')`);
  const o = await pc.run(`return toOpml()`); ok('export OPML', o.includes('Appeler Paul') && o.includes('Mémoire'));
  const link = await pc.run(`openShare('${m}'); await setShare(true); return $('#link').value`), ami = await b.device(link);
  ok('partage lisible, sans modification', await ami.run(`const n=document.querySelectorAll('.mini').length, no=!document.querySelector('.goal'); document.querySelector('.mini').click(); document.querySelector('.cell[data-day="${m}-01-05"]').click(); return n===12 && no && cur==='${m}-01-05' && $('#list').textContent.includes('Appeler Paul')`), await ami.run(`return $('#page').innerText`)); await ami.shot(S + '/m9.png');
  await pc.reload(); ok('après rechargement', await clean(pc) && await pc.run(`return isMap(cur)`));
  ok('aucune erreur', !b.logs.length, b.logs);
} catch (e) { bad++; console.log('ERREUR', e.message, b.logs); }
console.log(bad ? bad + ' échec(s)' : 'tout est bon'); await b.close(); process.exit(bad ? 1 : 0);
