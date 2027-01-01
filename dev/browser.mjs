// Pilote un Chrome temporaire, avec un profil isolé par appareil simulé.
import { spawn } from 'node:child_process'; import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function chrome(port = 9340) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'puce-'));
  const proc = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--disable-gpu', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank']);
  let v; for (let i = 0; i < 50 && !v; i++) { await sleep(200); try { v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch {} }
  const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const wait = {}, logs = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { wait[d.id]?.(d); } else if (d.method === 'Runtime.exceptionThrown') logs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const send = (method, params = {}, sessionId) => new Promise((ok, ko) => { wait[++n] = d => d.error ? ko(Error(method + ' ' + d.error.message)) : ok(d.result); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return {
    logs, sleep,
    async device(url, mobile) {
      const { browserContextId } = await send('Target.createBrowserContext');
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
      await send('Page.enable', {}, s); await send('Runtime.enable', {}, s);
      if (mobile) { await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }, s); await send('Emulation.setTouchEmulationEnabled', { enabled: true }, s); }
      await send('Page.navigate', { url }, s);
      const ready = async () => { for (let i = 0; i < 60; i++) { await sleep(150); try { if (await d.run(`return location.href!=='about:blank' && document.readyState==='complete' && (typeof nodes==='undefined' || $('#title .text').textContent!=='' || $('#page').children.length===1)`)) break; } catch {} } await sleep(250); };
      const d = {
        send: (m, p) => send(m, p, s),
        async run(code) { const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true }, s); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
        async shot(file) { fs.writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, s)).data, 'base64')); },
        async tap(x, y) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }, s); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, s); await sleep(120); },
        async tapOn(sel) { const b = await d.run(`const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]`); await d.tap(...b); },
        insert: text => send('Input.insertText', { text }, s),
        async key(key, code = key, vk = 13) { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, text: key === 'Enter' && type === 'keyDown' ? '\r' : undefined }, s); },
        go: async u => { await send('Page.navigate', { url: u }, s); await ready(); },
        reload: async () => { await send('Page.reload', {}, s); await sleep(300); await ready(); },
      };
      if (url !== 'about:blank') await ready();
      return d;
    },
    async close() { try { await send('Browser.close'); } catch {} await sleep(400); proc.kill(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch {} },
  };
}
