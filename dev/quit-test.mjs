// Une note écrite juste avant de recharger ou fermer la page doit être gardée.
import { chrome } from './browser.mjs';
const U = `http://localhost:${process.env.PORT}/`, b = await chrome(+process.env.PORT + 5000), d = await b.device(U); let lost = 0; const N = 16;
for (let i = 0; i < N; i++) {
  await d.run(`change(()=>{fromSpec({text:'vite ${i}'},ROOT)}); setTimeout(()=>location.reload(),${i % 4 * 45})`).catch(() => {});
  await b.sleep(350); for (let k = 0; k < 40; k++) { try { if (await d.run(`return document.readyState==='complete' && nodes.size>1 && $('#title .text').textContent!==''`)) break; } catch {} await b.sleep(80); }
  if (!await d.run(`return [...nodes.values()].some(n=>n.text==='vite ${i}')`)) lost++;
}
console.log(lost ? `${lost} échec(s) : notes perdues sur ${N}` : 'tout est bon'); await b.close(); process.exit(lost ? 1 : 0);
