import { chrome } from './browser.mjs';
const U = `http://localhost:${process.env.PORT}/`, b = await chrome(9342); let bad = 0;
const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : '→ ' + JSON.stringify(x)?.slice(0, 700)); };
const down = on => fetch(U + 'lab/down?on=' + (on ? 1 : 0));
const tree = `const T=i=>N(i).kids.length?[N(i).text,N(i).kids.map(T)]:N(i).text;`;
const dump = d => d.run(tree + `return JSON.stringify(T(ROOT))`);
const sync = async (...ds) => { for (const d of ds) await d.run(`await syncNow(); while(running) await new Promise(r=>setTimeout(r,20)); return state`); };
const doc = name => `N(ROOT).kids.find(i=>title(i).includes('${name}'))`;
try {
  const pc = await b.device(U), tel = await b.device(U, true);
  ok('démarrage sans erreur', !b.logs.length, b.logs);
  ok('état initial', await pc.run(`return $('#sync').textContent`) === 'Synchroniser mes appareils');
  // le PC écrit avant d'avoir un compte
  await pc.run(`go(${doc('Inbox')}); edit(N(cur).kids[0]); ta.value='Note du PC'; ta.dispatchEvent(new Event('input')); drop([${doc('Découvrir')}]);`);
  await pc.run(`openAccount(); $('#mail').value='essai@exemple.test'; $('#pass').value='mot-de-passe-fictif'; await account('signup')`);
  ok('message après création', (await pc.run(`return $('#account .say').textContent`)).startsWith('Compte créé'));
  await pc.run(`$('#pass').value='faux-mot-de-passe'; await account('login')`); ok('mauvais mot de passe', (await pc.run(`return $('#account .say').textContent`)) === 'E-mail ou mot de passe incorrect.');
  await pc.run(`$('#pass').value='mot-de-passe-fictif'; await account('login')`); ok('PC synchronisé', await pc.run(`return state+' '+unsynced.size`) === 'ok 0', await pc.run(`return state+' '+unsynced.size`));
  // le téléphone, neuf, se connecte
  await tel.run(`openAccount(); $('#mail').value='essai@exemple.test'; $('#pass').value='mot-de-passe-fictif'; await account('login')`);
  ok('téléphone identique, sans doublon', await dump(pc) === await dump(tel) && (await dump(tel)).includes('Note du PC') && !(await dump(tel)).includes('Découvrir'), [await dump(pc), await dump(tel)]);
  // second compte
  await tel.run(`$('#mail').value='autre@exemple.test'; $('#pass').value='mot-de-passe-fictif'; await account('signup')`); ok('pas de second compte', (await tel.run(`return $('#account .say').textContent`)).startsWith('Cet espace a déjà un compte'), await tel.run(`return $('#account .say').textContent`));
  // ajouts simultanés au même endroit, hors ligne
  await down(true);
  for (const [d, t] of [[pc, 'PC'], [tel, 'TEL']]) await d.run(`go(${doc('Inbox')}); change(()=>{fromSpec({text:'Ajout ${t}',kids:[{text:'enfant ${t}'}]},cur)}); await syncNow(); return state`);
  ok('panne affichée', (await pc.run(`return state`)) === 'retry'); await pc.reload(); ok('notes gardées après rechargement en panne', (await dump(pc)).includes('Ajout PC'));
  await down(false); await sync(pc, tel, pc);
  ok('deux ajouts gardés', await dump(pc) === await dump(tel) && ['Ajout PC', 'Ajout TEL', 'enfant PC', 'enfant TEL'].every(async x => (await dump(pc)).includes(x)), [await dump(pc), await dump(tel)]);
  ok('contenu', /Ajout PC.*enfant PC/.test(await dump(tel)) && /Ajout TEL.*enfant TEL/.test(await dump(pc)), await dump(pc));
  // même ligne modifiée des deux côtés
  const line = `N(${doc('Inbox')}).kids[0]`;
  await pc.run(`change(()=>{touch(${line}).text='version PC'})`); await tel.run(`change(()=>{touch(${line}).text='version TEL'})`);
  await sync(pc, tel, pc); let t = await dump(pc); ok('conflit : deux versions', t === await dump(tel) && t.includes('version PC') && t.includes('version TEL'), t);
  // texte d'un côté, case de l'autre
  await pc.run(`change(()=>{touch(${line}).text='fusion'})`); await tel.run(`change(()=>{touch(${line}).done=true})`);
  await sync(pc, tel, pc); ok('texte et case fusionnés', await pc.run(`return N(${line}).text+N(${line}).done`) === 'fusiontrue' && await tel.run(`return N(${line}).text+N(${line}).done`) === 'fusiontrue');
  // suppression d'un côté, modification de l'autre
  await pc.run(`const k=N(${doc('Inbox')}).kids.find(i=>N(i).text==='Ajout TEL'); change(()=>remove(k))`); await tel.run(`const k=N(${doc('Inbox')}).kids.find(i=>N(i).text==='Ajout TEL'); change(()=>{touch(N(k).kids[0]).text='enfant TEL précieux'})`);
  await sync(pc, tel, pc); t = await dump(pc); ok('modification sauvée malgré la suppression', t === await dump(tel) && t.includes('précieux'), t);
  // déplacements croisés
  await pc.run(`change(()=>{fromSpec({text:'X'},${doc('Projets')});fromSpec({text:'Y'},${doc('Projets')})})`); await sync(pc, tel);
  const byText = x => `[...nodes.values()].find(n=>n.text==='${x}').id`;
  await pc.run(`const x=${byText('X')},y=${byText('Y')}; change(()=>{detach(x);attach(x,y,0)})`); await tel.run(`const x=${byText('X')},y=${byText('Y')}; change(()=>{detach(y);attach(y,x,0)})`);
  await sync(pc, tel, pc, tel, pc); t = await dump(pc); ok('déplacement croisé sans boucle', t === await dump(tel) && t.includes('X') && t.includes('Y'), [t, await dump(tel)]);
  // frappe pendant la réception
  await pc.run(`go(${doc('Inbox')}); edit(N(cur).kids[0]); ta.value='je tape'; ta.dispatchEvent(new Event('input')); ta.setSelectionRange(3,3)`);
  await tel.run(`change(()=>{fromSpec({text:'arrivée'},${doc('Inbox')})})`); await sync(tel, pc, tel);
  ok('frappe non perturbée', await pc.run(`return [document.activeElement===ta, ta.value, ta.selectionStart].join()`) === 'true,je tape,3' && (await dump(pc)).includes('arrivée'), await pc.run(`return [document.activeElement===ta, ta.value, ta.selectionStart].join()`));
  // image
  await pc.run(`const c=document.createElement('canvas');c.width=3000;c.height=1500;c.getContext('2d').fillRect(0,0,9,9); await addImages([await new Promise(r=>c.toBlob(r))],N(cur).kids[0])`); await sync(pc, tel);
  ok('image reçue, réduite', await tel.run(`go(${doc('Inbox')}); await new Promise(r=>setTimeout(r,600)); return document.querySelector('.imgs img').naturalWidth`) === 2000);
  await down(true); await tel.reload(); ok('image lisible hors ligne', await tel.run(`return document.querySelector('.imgs img')?.naturalWidth`) === 2000); await down(false);
  // partage
  const link = await pc.run(`openShare(${doc('Inbox')}); await setShare(true); return $('#link').value`); ok('lien créé', /#s=[0-9a-f]{32}$/.test(link), link);
  const ami = await b.device(link), seen = await ami.run(`await new Promise(r=>setTimeout(r,500)); return JSON.stringify([document.body.className,$('#title .text').textContent,nodes.size,$('#page').innerText.includes('je tape'),[...nodes.values()].some(n=>n.text.includes('Projets')),document.querySelector('.imgs img')?.naturalWidth,(await indexedDB.databases()).length,$('#crumbs').textContent])`);
  ok('lecture partagée', /reader.*Inbox.*true,false,2000,0,""/.test(seen), seen);
  await ami.run(`document.querySelector('#list .text').click(); edit(N(cur).kids[0]); change(()=>{throw 1}); undo()`); ok('partage non modifiable', await ami.run(`return active===null && !document.querySelector('textarea')`));
  ok('pastille', await pc.run(`return !$('#chip').hidden`)); await pc.run(`await setShare(false)`); await ami.reload(); ok('partage coupé', (await ami.run(`return $('#page').textContent`)).startsWith('Ce lien ne fonctionne plus'));
  // sauvegarde restaurée sur un appareil, propagée à l'autre
  await pc.run(`const j=await makeBackup(); window.j=j; change(()=>{N(ROOT).kids.slice().forEach(remove)}); await syncNow()`); await sync(tel); ok('tout effacé partout', await dump(tel) === '""', await dump(tel));
  await pc.run(`await restore(JSON.parse(window.j))`); await sync(pc, tel); ok('sauvegarde rétablie partout', await dump(pc) === await dump(tel) && (await dump(tel)).includes('je tape'));
  // hors ligne complet : la page elle-même
  await pc.run(`await navigator.serviceWorker.ready; await new Promise(r=>setTimeout(r,300))`); await pc.send('Network.enable'); await pc.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }); await pc.reload();
  ok('s\'ouvre sans réseau', (await pc.run(`return title(ROOT)+nodes.size`)) !== 'Mes notes0' && (await dump(pc)).includes('je tape'), await pc.run(`return document.title`));
  ok('état hors ligne', ['offline', 'retry'].includes(await pc.run(`return state`)), await pc.run(`return state`));
  await pc.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await pc.run(`await signOut()`); ok('déconnexion garde les notes', await pc.run(`return state`) === 'off' && (await dump(pc)).includes('je tape'));
  ok('aucune erreur JavaScript', !b.logs.length, b.logs);
} catch (e) { bad++; console.log('ERREUR', e.message, b.logs.slice(0, 3)); }
console.log(bad ? bad + ' échec(s)' : 'tout est bon'); await b.close(); process.exit(bad ? 1 : 0);
