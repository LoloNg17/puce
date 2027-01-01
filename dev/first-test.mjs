// Premiers pas : contenu de départ partagé, et reprise des notes du tout premier prototype.
import { chrome } from './browser.mjs';
const U = `http://localhost:${process.env.PORT}/`, b = await chrome(+process.env.PORT + 5000); let bad = 0;
const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : '→ ' + JSON.stringify(x)?.slice(0, 600)); };
const docs = d => d.run(`return N(ROOT).kids.map(title).join(' | ')`), log = (d, k) => d.run(`$('#mail').value='essai@exemple.test'; $('#pass').value='mot-de-passe-fictif'; await account('${k}'); await syncNow(); while(running) await new Promise(r=>setTimeout(r,20)); return state`);
const old = d => d.run(`const ids=new Map([[ROOT,ROOT]]); nodes.forEach((_,i)=>i===ROOT||ids.set(i,'vieux'+ids.size)); const all=[...nodes.values()].map(n=>({...copy(n),id:ids.get(n.id),up:n.up&&ids.get(n.up),kids:n.kids.map(k=>ids.get(k))}));
  await flush(); const t=db.transaction(['nodes','base','meta'],'readwrite'); for(const s of ['nodes','base','meta']) t.objectStore(s).clear(); all.forEach(n=>t.objectStore('nodes').put(n,n.id)); await finished(t); dirty.clear(); dirtyBase.clear()`);
try {
  for (const first of ['ancien', 'neuf']) {
    const pc = await b.device(U), tel = await b.device(U, true);
    await old(pc); await pc.reload(); await pc.run(`go(N(ROOT).kids[1]); change(()=>{fromSpec({text:'note du prototype'},cur)})`);
    ok(first + ' : reprise', await pc.run(`return nodes.has('vieux1') && !nodes.has('debut-1')`));
    if (first === 'ancien') { await log(pc, 'signup'); await log(pc, 'login'); await log(tel, 'login'); } else { await log(tel, 'login'); await log(pc, 'login'); await tel.run(`await syncNow()`); }
    await b.sleep(300); const a = await docs(pc), t = await docs(tel);
    ok(first + ' : pas de doublon', a === t && a.split(' | ').length === 5, [a, t]);
    ok(first + ' : notes reprises', await tel.run(`return [...nodes.values()].some(n=>n.text==='note du prototype')`));
  }
  const pc = await b.device(U); await log(pc, 'login');
  const link = await pc.run(`openShare(N(ROOT).kids.find(i=>title(i).includes('Découvrir'))); await setShare(true); return $('#link').value`), ami = await b.device(link);
  ok('partage d\'un document jamais modifié', (await ami.run(`return $('#page').innerText`)).includes('Clique sur cette ligne'));
  ok('aucune erreur', !b.logs.length, b.logs);
} catch (e) { bad++; console.log('ERREUR', e.message); }
console.log(bad ? bad + ' échec(s)' : 'tout est bon'); await b.close(); process.exit(bad ? 1 : 0);
