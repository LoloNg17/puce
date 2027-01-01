// Planche de contrôle visuel : toutes les combinaisons de styles, en clair et en sombre.
import { chrome } from './browser.mjs';
const b = await chrome(9371), S = process.env.SHOTS;
for (const theme of ['dark', 'light']) {
  const d = await b.device(`http://localhost:${process.env.PORT}/`, true);
  await d.send('Emulation.setDeviceMetricsOverride', { width: 430, height: 900, deviceScaleFactor: 1.6, mobile: true });
  await d.run(String.raw`paintTheme('${theme}'); let id; const c='\x60';
    const L=['Surligné =={v}'+c+'html'+c+'== et =={r}un '+c+'bout'+c+' de code==','Seul '+c+'code'+c+' et #tag','=={b}un #tag surligné== et =={o}**gras** __italique__ ~~barré~~==','==lien [[📥 Inbox]] et https://exemple.fr==','Lien [[📥 Inbox]], [[Absente]], **[[📝 Scripts]]**','=={r}Un long passage surligné qui continue sur plusieurs lignes pour voir les bords== fin','=={v}vert==, =={b}bleu==. ==a== =={r}b==','==absente [[Nulle part]]=='];
    change(()=>{id=fromSpec({text:'Styles =={v}'+c+'html'+c+'==',kids:[...L.map(text=>({text})),{text:L[0]+' #tag [[📥 Inbox]] '+c+'x'+c,done:true},{text:'Repliée =={b}ici==',fold:true,kids:[{text:'x'}]},{text:'Parent',kids:[{text:'enfant =={o}surligné=='}]}]},ROOT)}); go(id)`);
  await d.shot(`${S}/look-${theme}-1.png`);
  const shots = [0, 2, 3]; for (const i of shots) { await d.run(`edit(N(cur).kids[${i}])`); await b.sleep(80); await d.run(`window['r${i}']=ed.parentNode.cloneNode(true)`); }
  await d.run(`leave(); pick(N(cur).kids[0],N(cur).kids[2]); const o=el('div'); o.style.cssText='position:fixed;left:0;right:0;bottom:0;padding:16px;background:var(--paper);border-top:2px solid gray;z-index:99'; o.append(...[${shots}].map(i=>{const x=window['r'+i]; x.style.margin='0 0 14px'; return x})); document.body.append(o)`);
  await d.shot(`${S}/look-${theme}-2.png`);
}
await b.close();
const c2 = await chrome(9372), s = await c2.device('about:blank'), fs = await import('node:fs');
await s.send('Emulation.setDeviceMetricsOverride', { width: 1760, height: 920, deviceScaleFactor: 1, mobile: false });
await s.run(`document.body.style.cssText='margin:0;display:flex;gap:8px;background:#888'; for (const x of ${JSON.stringify(['dark-1', 'dark-2', 'light-1', 'light-2'].map(n => 'data:image/png;base64,' + fs.readFileSync(`${S}/look-${n}.png`).toString('base64')))}) { const i=new Image(); i.src=x; i.style.width='432px'; document.body.append(i); await i.decode(); }`);
await s.shot(S + '/look.png'); await c2.close(); process.exit();
