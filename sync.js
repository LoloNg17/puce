'use strict';
/* ───────── Synchronisation ─────────
   L'appareil garde toujours une copie complète. « base » retient la dernière version commune
   avec le serveur : elle sert à savoir quoi envoyer et à fusionner sans rien perdre. */
const cloud = typeof CLOUD === 'object' && window.supabase
  ? supabase.createClient(CLOUD.url, CLOUD.key, { auth: { storageKey: 'puce.auth' } }) : null;
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const core = n => n ? JSON.stringify([n.up, n.kids, n.text, n.fold, n.done, !!n.folder, n.imgs, Object.entries(n.links).sort()]) : '';
const unsynced = new Set();
function audit() { // ce qui diffère de la dernière version commune
  unsynced.clear();
  nodes.forEach((n, id) => { if (!base.get(id)?.rev || core(base.get(id).n) !== core(n)) unsynced.add(id); });
  base.forEach((b, id) => { if (b.n && !N(id)) unsynced.add(id); });
}
function pending() {
  const items = [];
  for (const id of unsynced) {
    const n = N(id), b = base.get(id);
    if (core(n) === core(b?.n) && (b?.rev || !n)) { unsynced.delete(id); continue; }
    if (!n) { items.push({ id, base: b.rev, deleted: true }); continue; }
    const { up, kids, text, fold, done, folder, imgs, links, at } = n;
    items.push({ id, up, base: b?.rev || 0, data: { kids, text, fold, done, folder: !!folder, imgs, links, at } });
  }
  return items;
}

/* Fusion à trois : b = version commune, mine = cet appareil, theirs = serveur */
function mergeList(b, mine, theirs) {
  if (same(mine, b)) return theirs;
  if (same(theirs, b)) return mine;
  const was = new Set(b), has = new Set(mine), out = theirs.filter(x => has.has(x) || !was.has(x));
  mine.forEach((x, i) => {
    if (was.has(x) || out.includes(x)) return;
    const prev = mine.slice(0, i).reverse().find(y => out.includes(y));
    out.splice(prev === undefined ? 0 : out.indexOf(prev) + 1, 0, x);
  });
  return out;
}
const body = n => [n.text, n.imgs, n.done];
function merge(b, mine, theirs, clash) {
  if (!theirs) return !mine || (b && same(body(b), body(mine))) ? null : mine;
  if (!mine) return b && same(body(b), body(theirs)) ? null : theirs;
  b ||= blank({ text: null, up: undefined });
  const out = copy(theirs);
  for (const k of ['up', 'fold', 'done', 'folder']) if ((mine[k] ?? false) !== (b[k] ?? false)) out[k] = mine[k];
  out.kids = [...mergeList(b.kids, mine.kids, theirs.kids)];
  out.imgs = [...mergeList(b.imgs, mine.imgs, theirs.imgs)];
  out.links = { ...theirs.links, ...mine.links };
  out.at = Math.max(mine.at, theirs.at);
  if (mine.text !== b.text && mine.text !== theirs.text) {
    // Même puce modifiée des deux côtés : on garde les deux textes, l'un sous l'autre.
    if (theirs.text !== b.text && theirs.text && mine.text) clash.push({ next: mine.id, text: theirs.text, links: { ...theirs.links } });
    if (mine.text || theirs.text === b.text) out.text = mine.text;
  }
  return out;
}
// Remet l'arbre d'aplomb : « up » fait foi, aucune puce n'est perdue, aucune boucle.
function heal() {
  const fixed = new Set(), safe = new Set([ROOT]), sons = new Map();
  const move = n => { n.up = ROOT; fixed.add(n.id); };
  nodes.forEach((n, id) => { if (id !== ROOT && (n.up === id || !N(n.up))) move(n); });
  nodes.forEach((n, id) => {
    const seen = [];
    for (let i = id; !safe.has(i); i = N(i).up) { if (seen.includes(i)) { move(N(i)); break; } seen.push(i); }
    seen.forEach(i => safe.add(i));
  });
  nodes.forEach((n, id) => { if (id !== ROOT) (sons.get(n.up) || sons.set(n.up, []).get(n.up)).push(n); });
  nodes.forEach((n, id) => {
    const mine = (sons.get(id) || []).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).map(s => s.id), ok = new Set(mine);
    const kids = [...new Set(n.kids)].filter(k => ok.delete(k));
    kids.push(...mine.filter(k => ok.has(k)));
    if (!same(kids, n.kids)) { n.kids = kids; fixed.add(id); }
  });
  return [...fixed];
}
const fromRow = r => {
  const d = r.data || {}, list = x => Array.isArray(x) ? x.map(String) : [];
  return blank({ id: r.id, up: r.up, text: String(d.text ?? ''), kids: list(d.kids), imgs: list(d.imgs), links: { ...d.links }, fold: !!d.fold, done: !!d.done, folder: !!d.folder, at: +d.at || 0 });
};
function absorb(rows, upTo) {
  const at = caret(), last = new Map(rows.map(r => [r.id, r])), changed = new Set(), clash = [];
  for (const [id, r] of last) {
    const b = base.get(id);
    if (b?.rev === r.rev) continue;
    const theirs = r.deleted ? null : fromRow(r), mine = N(id), out = merge(b?.n, mine, theirs, clash);
    base.set(id, { rev: r.rev, n: theirs && copy(theirs) });
    dirtyBase.add(id);
    if (core(out) !== core(mine)) changed.add(id);
    out ? nodes.set(id, out) : nodes.delete(id);
    core(out) === core(theirs) ? unsynced.delete(id) : unsynced.add(id);
  }
  for (const c of clash) {
    const n = N(c.next), id = uid();
    nodes.set(id, blank({ id, up: n.up, text: c.text, links: c.links }));
    N(n.up)?.kids.splice(N(n.up).kids.indexOf(c.next) + 1, 0, id);
    changed.add(id).add(n.up); unsynced.add(id).add(n.up);
  }
  if (changed.size) for (const id of heal()) { changed.add(id); unsynced.add(id); }
  since = upTo;
  save(changed);
  if (!changed.size) return;
  past = []; future = []; titles = null;
  if (sel && !(N(sel.a) && N(sel.b))) sel = null;
  if (!N(cur)) go(ROOT);
  else if (at && N(at[0])) { if (ta.value !== N(at[0]).text) ta.value = N(at[0]).text; paint(); render(); if (document.activeElement === ta) ta.setSelectionRange(at[1], at[2]); }
  else { active = null; render(); }
  if (clash.length) toast('Une puce a été modifiée sur deux appareils : les deux versions sont gardées, l\'une sous l\'autre.');
}

/* Échanges avec le serveur */
let me = null, state = 'off', running = false, again = false, timer = 0, channel = null;
const shares = new Map();
async function call(name, args) {
  const { data, error } = await cloud.rpc(name, args);
  if (error) throw error;
  return data;
}
function later(ms = 1500) {
  if (!cloud || !localStorage.getItem('puce.account') || reader) return;
  if (ms < 300) { clearTimeout(timer); timer = 0; }
  timer ||= setTimeout(() => { timer = 0; syncNow(); }, ms);
}
async function pull() {
  const rows = [];
  for (let from = since; ;) {
    const page = await call('pull_notes', { since: from });
    if (!page.length) { if (rows.length) absorb(rows, from); return; }
    rows.push(...page);
    from = page.at(-1).rev;
  }
}
async function syncNow() {
  if (!cloud || reader || !db) return;
  if (running) { again = true; return; }
  if (!navigator.onLine && localStorage.getItem('puce.account')) return setState('offline');
  running = true;
  try {
    const { data } = await cloud.auth.getSession();
    if (!data.session) { setState(!localStorage.getItem('puce.account') ? 'off' : navigator.onLine ? 'login' : 'offline'); return; }
    if (me !== data.session.user.id) await welcome(data.session.user);
    await flush();
    await pull();
    await sendImages();
    for (let i = 0; i < 8; i++) {
      const items = pending();
      if (!items.length) break;
      const sent = new Map(items.map(x => [x.id, copy(N(x.id)) || null])), r = await call('push_notes', { items });
      if (!r.ok) { await pull(); continue; }
      sent.forEach((n, id) => { base.set(id, { rev: r.revs[id], n }); dirtyBase.add(id); if (core(N(id)) === core(n)) unsynced.delete(id); });
      await flush();
    }
    await flush();
    setState('ok');
    if (missing.size) { missing.clear(); rows.forEach(r => { r.pics = null; }); titleRow.pics = null; render(); }
  } catch (e) {
    console.warn('Synchro :', e.message || e);
    setState(navigator.onLine ? 'retry' : 'offline');
    later(15000);
  } finally {
    running = false;
    if (again) { again = false; later(400); }
  }
}
async function welcome(user) {
  // Un autre compte que celui de la dernière synchro : on repart de zéro pour la comparaison.
  if (owner && owner !== user.id) { base.forEach((_, id) => dirtyBase.add(id)); base.clear(); since = 0; audit(); await db.transaction('sent', 'readwrite').objectStore('sent').clear(); }
  me = owner = user.id;
  localStorage.setItem('puce.account', user.email || 'connecté');
  channel && cloud.removeChannel(channel);
  channel = cloud.channel('notes').on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter: 'user_id=eq.' + me }, () => later(200)).subscribe();
  await loadShares();
}
async function loadShares() {
  const { data, error } = await cloud.from('shares').select('note_id, token');
  if (error) throw error;
  shares.clear();
  data.forEach(s => shares.set(s.note_id, s.token));
  drawFrame();
}
async function sendImages() {
  const used = new Set([...nodes.values()].flatMap(n => n.imgs)), t = db.transaction(['images', 'sent']);
  const [have, sent] = await Promise.all([wait(t.objectStore('images').getAllKeys()), wait(t.objectStore('sent').getAllKeys())]), done = new Set(sent);
  for (const id of have) {
    if (!used.has(id) || done.has(id)) continue;
    const { blob } = await wait(db.transaction('images').objectStore('images').get(id));
    const { error } = await cloud.storage.from('images').upload(`${me}/${id}`, blob, { contentType: blob.type });
    if (error && !/exist|duplicate/i.test(error.message)) {
      if (!(+error.statusCode >= 400 && +error.statusCode < 500)) throw error;
      toast('Une image n\'a pas pu être synchronisée : elle reste sur cet appareil.');
      continue;
    }
    await wait(db.transaction('sent', 'readwrite').objectStore('sent').put(1, id));
  }
}
async function fetchPicture(id) {
  const from = reader ? reader.owner : me || owner;
  if (!cloud || !from) return null;
  const { data } = await cloud.storage.from('images').download(`${from}/${id}`);
  return data || null;
}

/* État affiché et compte */
function setState(s) { state = localStorage.getItem('puce.account') ? s : 'off'; drawSync(); }
function drawSync() {
  const b = $('#sync'), n = unsynced.size;
  b.dataset.state = state;
  b.textContent = {
    off: 'Synchroniser mes appareils', wait: 'Synchronisation…', ok: 'Synchronisé', login: 'Reconnecte-toi pour synchroniser',
    offline: n ? 'Hors ligne, envoi au retour du réseau' : 'Hors ligne', retry: 'Synchro interrompue, nouvel essai',
  }[state];
}
function explain(e) {
  const m = e.message || '';
  if (/invalid login/i.test(m)) return 'E-mail ou mot de passe incorrect.';
  if (/not confirmed/i.test(m)) return 'Confirme d\'abord ton adresse avec le lien reçu par e-mail.';
  if (/compte unique|database error|already registered/i.test(m)) return 'Cet espace a déjà un compte. Connecte-toi avec celui-ci.';
  if (/not authorized|cannot be used/i.test(m)) return 'Cette adresse ne peut pas recevoir l\'e-mail de confirmation. Utilise celle de ton compte Supabase.';
  if (/rate limit|security purposes/i.test(m)) return 'Trop d\'essais rapprochés. Attends un peu avant de recommencer.';
  if (/fetch|network/i.test(m)) return 'Pas de connexion. Vérifie le réseau et réessaie.';
  if (/password/i.test(m)) return 'Ce mot de passe est refusé : prends-en un plus long, avec lettres et chiffres.';
  return 'La demande a échoué : ' + m;
}
function openAccount() {
  document.body.classList.remove('side-open');
  const email = localStorage.getItem('puce.account'), on = email && state !== 'login';
  $('#account').dataset.mode = on ? 'on' : 'login';
  $('#account .who').textContent = email || '';
  $('#account .how').textContent = { ok: 'Toutes tes notes sont à jour.', offline: 'Tu es hors ligne. Tes notes partiront dès le retour du réseau.' }[state] || 'La synchronisation reprend dès que possible.';
  $('#account .say').textContent = '';
  if (email) $('#mail').value = email;
  $('#account').showModal();
}
async function account(kind) {
  const email = $('#mail').value.trim(), password = $('#pass').value, say = t => { $('#account .say').textContent = t; }, back = location.origin === 'null' ? undefined : location.origin + location.pathname;
  if (!$('#mail').reportValidity()) return;
  if (kind !== 'forgot' && !$('#pass').reportValidity()) return;
  say('Un instant…');
  const r = kind === 'login' ? await cloud.auth.signInWithPassword({ email, password })
    : kind === 'signup' ? await cloud.auth.signUp({ email, password, options: { emailRedirectTo: back } })
    : await cloud.auth.resetPasswordForEmail(email, { redirectTo: back });
  if (r.error) return say(explain(r.error));
  if (kind === 'forgot') return say('Si ce compte existe, un lien pour changer de mot de passe arrive par e-mail.');
  if (!r.data.session) return say('Compte créé. Ouvre l\'e-mail reçu, clique sur le lien, puis reviens te connecter ici.');
  $('#pass').value = '';
  localStorage.setItem('puce.account', email);
  $('#account').close();
  await syncNow();
  if (state === 'ok') toast('Cet appareil est synchronisé.');
}
async function signOut() {
  $('#account').close();
  if (unsynced.size && !await ask('Certaines modifications ne sont pas encore envoyées. Elles resteront seulement sur cet appareil.', 'Me déconnecter')) return;
  localStorage.removeItem('puce.account');
  await cloud.auth.signOut({ scope: 'local' });
  if (channel) cloud.removeChannel(channel);
  me = channel = null; shares.clear();
  setState('off'); drawFrame();
  toast('Déconnecté. Tes notes restent sur cet appareil.');
}

/* Partage en lecture seule */
const sharedFrom = id => path(id).reverse().find(i => shares.has(i));
const shareLink = id => `${location.href.split('#')[0]}#s=${shares.get(id)}`;
let sharing = null;
function openShare(id) {
  if (!me) { openAccount(); $('#account .say').textContent = 'Connecte-toi d\'abord : un lien de partage a besoin de la synchro.'; return; }
  sharing = id;
  const on = shares.has(id), d = $('#share');
  d.dataset.on = on ? 1 : '';
  d.querySelector('h2').textContent = on ? 'Note partagée' : 'Partager cette note';
  d.querySelector('p').textContent = `Toute personne qui a le lien ${on ? 'peut' : 'pourra'} lire « ${title(id)} » et tout son contenu, images comprises, y compris tes prochains ajouts. Elle ne peut rien modifier.`;
  if (on) $('#link').value = shareLink(id);
  if (!d.open) d.showModal();
}
async function setShare(on) {
  const id = sharing;
  if (on) { await syncNow(); if (state !== 'ok') { $('#share').close(); return toast('Le lien n\'a pas été créé : la synchro doit d\'abord aboutir.'); } }
  const { error } = on ? await cloud.from('shares').insert({ note_id: id }) : await cloud.from('shares').delete().eq('note_id', id);
  if (error && error.code !== '23505') { $('#share').close(); return toast(on ? 'Le lien n\'a pas pu être créé. Réessaie.' : 'Le partage est toujours actif : réessaie de l\'arrêter.'); }
  await loadShares();
  if (on) return openShare(id);
  $('#share').close();
  toast('Partage arrêté. Le lien ne fonctionne plus.');
}
// Page ouverte par un lien de partage : lecture seule, rien n'est enregistré ici.
async function openReader(token, id) {
  document.body.classList.add('reader');
  reader = { token };
  let d;
  try { d = await call('read_share', { share: token }); }
  catch (e) { console.warn(e); $('#page').replaceChildren(el('p', '', 'La note n\'a pas pu être chargée. Vérifie ta connexion, puis recharge la page.')); return; }
  if (!d) { $('#page').replaceChildren(el('p', '', 'Ce lien ne fonctionne plus : le partage a été arrêté ou la note supprimée.')); return; }
  reader = { token, owner: d.owner, top: d.top };
  nodes.set(ROOT, blank({ id: ROOT }));
  for (const r of d.notes) nodes.set(r.id, fromRow(r));
  N(d.top).up = ROOT;
  heal();
  go(N(id) ? id : d.top);
}

function startSync() {
  if (!cloud) { $('#sync').hidden = true; return; }
  audit();
  cloud.auth.onAuthStateChange(event => {
    if (event === 'PASSWORD_RECOVERY') setTimeout(() => $('#newpass').showModal());
    else if (event === 'SIGNED_OUT') { me = null; setState(localStorage.getItem('puce.account') ? 'login' : 'off'); }
    else if (event === 'SIGNED_IN') setTimeout(syncNow);
  });
  addEventListener('online', () => later(0));
  addEventListener('offline', () => { if (localStorage.getItem('puce.account')) setState('offline'); });
  addEventListener('focus', () => later(250));
  document.addEventListener('visibilitychange', () => later(0));
  setInterval(() => { if (document.visibilityState === 'visible') later(0); }, 60000);
  setState(localStorage.getItem('puce.account') ? 'wait' : 'off');
  syncNow();
}
Object.assign(actions, {
  account: openAccount,
  login: () => account('login'), signup: () => account('signup'), forgot: () => account('forgot'),
  signout: signOut,
  'sync-now': () => { $('#account').close(); syncNow(); },
  'share-on': () => setShare(true), 'share-off': () => setShare(false),
  'share-copy': () => { $('#link').select(); navigator.clipboard.writeText($('#link').value).then(() => toast('Lien copié'), () => toast('Copie le lien sélectionné avec Ctrl C.')); },
  'share-chip': () => openShare(sharedFrom(cur)),
  newpass: async () => {
    if (!$('#pass2').reportValidity()) return;
    const { error } = await cloud.auth.updateUser({ password: $('#pass2').value });
    if (error) return toast(explain(error));
    $('#pass2').value = ''; $('#newpass').close(); toast('Mot de passe changé.');
  },
});
