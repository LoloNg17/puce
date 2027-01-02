import { chrome } from './browser.mjs';
const b = await chrome(9391), url = `http://localhost:${process.env.PORT}/`, S = process.env.SHOTS; let bad = 0;
const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : '→ ' + JSON.stringify(x)); };
const D = 'https://docs.google.com/document/d/1AbCdEf/edit?tab=t.0', Y = 'https://www.youtube.com/watch?v=abc';
const d = await b.device(url); // PC
const text = (i = 0) => d.run(`return N(N(cur).kids[${i}]).text`), pill = () => d.run(`return $('#pill').hidden ? '' : $('#pill').textContent`);
const put = t => d.run(`if (active) leave(); newDoc(); const id=cur; change(()=>{touch(id).text='Essai'; return [fromSpec({text:''},id),0]})`).then(() => d.insert(t)).then(() => b.sleep(60));
const clickOn = async sel => { const [x, y] = await d.run(`const r=$(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]`); for (const type of ['mousePressed', 'mouseReleased']) await d.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await b.sleep(100); };
const name = async t => { await d.run(`$('#l-name').select()`); await (t ? d.insert(t) : d.key('Delete', 'Delete', 46)); await d.key('Enter'); await b.sleep(100); };

await put(`Offre et conception (merci S.) ${D} `); ok('proposition après un lien et une espace', await pill() === 'Ajouter un libellé', await pill()); await d.shot(S + '/label-1.png');
await clickOn('#pill button'); ok('titre déjà écrit repris', await d.run(`return $('#l-name').value`) === 'Offre et conception (merci S.)'); ok('aperçu', await d.run(`return $('#label .seen').textContent.trim()`) === 'Offre et conception (merci S.)'); await d.shot(S + '/label-2.png');
await d.key('Enter'); await b.sleep(100); ok('enregistré', await text() === `[Offre et conception (merci S.)](${D}) `, await text());
ok('seul le libellé est visible', await d.run(`const a=$('#list .text a'); return a.textContent==='Offre et conception (merci S.)' && a.href===${JSON.stringify(D)} && !$('#list .text').textContent.includes('http') && !active`)); await d.shot(S + '/label-3.png');
await d.run(`undo()`); ok('annuler', await text() === `Offre et conception (merci S.) ${D} `, await text()); await d.run(`redo()`);
await d.run(`leave(); openMenu([N(cur).kids[0]], {left:300,right:500,top:100,bottom:120})`); await d.run(`[...document.querySelectorAll('#menu button')].find(x=>x.textContent==='Modifier le libellé').click()`); ok('menu ••• : libellé actuel', await d.run(`return $('#l-name').value`) === 'Offre et conception (merci S.)'); await name('Mon [offre]'); ok('modifié, crochets remplacés', await text() === `[Mon (offre)](${D}) `, await text());
await d.run(`edit(N(cur).kids[0], 4)`); ok('proposition dans un lien nommé', await pill() === 'Modifier le libellé'); await clickOn('#pill button'); await name(''); ok('libellé vidé : adresse seule', await text() === D + ' ', await text());

await put(Y); await d.run(`actions.label()`); await name('How to make 1 million'); ok('lien seul', await text() === `[How to make 1 million](${Y})`, await text()); ok('titre et recherche', await d.run(`const id=N(cur).kids[0]; return title(id)==='How to make 1 million' && find('million')[0]===id`));
await put(`Regarde ceci : ${Y}`); await d.run(`actions.label()`); await name('Vidéo de Paul'); ok('libellé sans rapport : texte gardé', await text() === `Regarde ceci : [Vidéo de Paul](${Y})`, await text());
await put(`Brainstoming offre ${Y}`); await d.run(`actions.label()`); await name('Brainstorming offre'); ok('faute corrigée : pas de doublon', await text() === `[Brainstorming offre](${Y})`, await text());
await put(`==Titre ${Y}== puis ${D}.`); ok('ponctuation : pas de proposition', !await pill()); await d.run(`openLabel(active, linksIn(ta.value)[0])`); await d.key('Enter'); await b.sleep(80); ok('dans un surlignage', await text() === `==[Titre](${Y})== puis ${D}.`, await text()); ok('surlignage gardé', await d.run(`return !!$('#list mark a')`));
await d.run(`openLabel(N(cur).kids[0], linksIn(N(N(cur).kids[0]).text)[1])`); await name('Doc'); ok('second lien', await text() === `==[Titre](${Y})== puis [Doc](${D}).`, await text()); await d.run(`openLabel(N(cur).kids[0], linksIn(N(N(cur).kids[0]).text)[0])`); await name(''); ok('retiré dans un surlignage', await d.run(`const k=linksIn(N(N(cur).kids[0]).text); return k.length===2 && k[0].url===${JSON.stringify(Y)} && !k[0].named && plain(N(cur).kids[0])===${JSON.stringify(Y)}+' puis Doc.'`), await text());
await put('Voir!https://fr.wikipedia.org/wiki/Puce_(insecte)?a=1'); await d.run(`openLabel(active, linksIn(ta.value)[0])`); await name('Wiki'); ok('parenthèses et point d\'exclamation', await d.run(`const a=$('#list .text a'); return a?.textContent==='Wiki' && a.href.endsWith('Puce_%28insecte%29?a=1') && !$('#list .text img')`), await text());
await put(Y); await d.run(`actions.label()`); await d.key('Escape', 'Escape', 27); await b.sleep(120); ok('Échap : rien ne change, curseur rendu', await text() === Y && await d.run(`return document.activeElement===ta && ta.selectionStart===ta.value.length`), await text());
await d.run(`actions.label()`); await d.run(`N(N(cur).kids[0]).text='avant '+${JSON.stringify(Y)}`); await name('Autre'); ok('ligne changée entre-temps', await text() === `avant [Autre](${Y})`, await text());
await put(Y); await d.run(`actions.label()`); await d.run(`N(N(cur).kids[0]).text='plus de lien'`); await name('Autre'); ok('lien disparu : rien écrasé', await text() === 'plus de lien', await text());
await put('mes mots'); await d.run(`ta.select(); const dt=new DataTransfer(); dt.setData('text/plain',${JSON.stringify(Y)}); ta.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))`); ok('coller sur des mots', await text() === `[mes mots](${Y})`, await text());
ok('miroir exact', await d.run(`return mirror.textContent===ta.value+'\\u200b'`)); await d.shot(S + '/label-4.png');
await d.insert(' et la suite'); await b.sleep(60); ok('la proposition s\'efface en écrivant', !await pill()); await put('rien ici'); ok('pas de lien, pas de proposition', !await pill());

const m = await b.device(url, true); // téléphone
await m.run(`newDoc(); const id=cur; change(()=>{touch(id).text='Essai'; return [fromSpec({text:''},id),0]})`); await m.insert(`Ma vidéo ${Y}`); await b.sleep(80); await m.shot(S + '/label-5.png');
ok('au doigt : proposition à l\'écran', await m.run(`const r=$('#pill').getBoundingClientRect(); return !$('#pill').hidden && r.height>=40 && r.left>=0 && r.right<=innerWidth && r.bottom<innerHeight-50`)); await m.tapOn('#pill button'); await b.sleep(150); ok('au doigt : fenêtre', await m.run(`return $('#label').open && $('#l-name').value==='Ma vidéo'`)); await m.shot(S + '/label-6.png');
await m.tapOn('#label .solid'); await b.sleep(150); ok('au doigt : enregistré', await m.run(`return N(N(cur).kids[0]).text`) === `[Ma vidéo](${Y})`);
await m.tapOn('#list .more'); await b.sleep(100); ok('au doigt : menu •••', await m.run(`return [...document.querySelectorAll('#menu button')].some(x=>x.textContent==='Modifier le libellé')`)); await m.shot(S + '/label-7.png');
ok('aucune erreur', !b.logs.length, b.logs); console.log(bad ? bad + ' échec(s)' : 'tout est bon'); await b.close(); process.exit(bad ? 1 : 0);
