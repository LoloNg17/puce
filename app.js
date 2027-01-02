'use strict';
const BUILD = '01e1862650', PAGE = document.currentScript.src.split('?v=')[1];
const $ = s => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
// Inscrit en premier : si une page plus ancienne fait échouer la suite du script, start() peut encore la réparer.
addEventListener('DOMContentLoaded', () => start().catch(broken));
const uid = () => [...crypto.getRandomValues(new Uint8Array(9))].map(b => b.toString(36).padStart(2, '0')).join('');

/* ───────── Données ─────────
   Tout est une puce : { id, up, kids, text, fold, done, imgs, links, at }.
   Les documents et dossiers sont les enfants de ROOT ou d'un dossier (folder). links associe le libellé d'un [[lien]] à l'id visé. */
const ROOT = 'root';
const nodes = new Map();
const N = id => nodes.get(id);
const blank = p => ({ up: null, kids: [], text: '', fold: false, done: false, folder: false, imgs: [], links: {}, at: Date.now(), ...p });
const copy = n => n && { ...n, kids: [...n.kids], imgs: [...n.imgs], links: { ...n.links } };

/* ───────── Stockage (IndexedDB) ───────── */
let db, rev, saveTimer, reader = null;
const dirty = new Set();
// Pour la synchro : dernière version commune avec le serveur, et jusqu'où on l'a lu.
let since = 0, owner = null;
const base = new Map(), dirtyBase = new Set(), missing = new Set();
const wait = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const finished = t => new Promise((ok, ko) => { t.oncomplete = ok; t.onerror = t.onabort = () => ko(t.error); });

function openDb() {
  const r = indexedDB.open('puce', 2);
  r.onupgradeneeded = () => ['nodes', 'images', 'meta', 'base', 'sent'].forEach(s => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s));
  r.onblocked = () => toast('Ferme les autres onglets de Puce pour terminer la mise à jour.');
  return wait(r).then(d => { d.onversionchange = () => d.close(); return d; });
}
function save(ids) {
  for (const id of ids) { dirty.add(id); unsynced.add(id); }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 150);
  later();
}
async function flush() {
  clearTimeout(saveTimer);
  if (reader || (!dirty.size && !dirtyBase.size)) return;
  const batch = [...dirty], common = [...dirtyBase];
  dirty.clear(); dirtyBase.clear();
  try {
    // Une seule transaction : notes et version commune doivent toujours avancer ensemble.
    const t = db.transaction(['nodes', 'base', 'meta'], 'readwrite'), s = t.objectStore('nodes'), b = t.objectStore('base'), m = t.objectStore('meta');
    for (const id of batch) N(id) ? s.put(N(id), id) : s.delete(id);
    for (const id of common) base.has(id) ? b.put(base.get(id), id) : b.delete(id);
    m.put(since, 'since'); m.put(owner, 'owner'); m.put(2, 'format');
    m.put(rev = uid(), 'rev');
    t.commit?.(); // sans attendre : la page est peut-être en train de se fermer
    await finished(t);
  } catch (e) {
    batch.forEach(id => dirty.add(id)); common.forEach(id => dirtyBase.add(id));
    toast("Tes dernières modifications n'ont pas pu être enregistrées. Fais une sauvegarde complète avant de fermer.");
    console.error(e);
  }
}
async function load() {
  const t = db.transaction(['nodes', 'base', 'meta']), b = t.objectStore('base'), m = t.objectStore('meta');
  const [all, ids, common, r, from, who, format] = await Promise.all([wait(t.objectStore('nodes').getAll()), wait(b.getAllKeys()), wait(b.getAll()), wait(m.get('rev')), wait(m.get('since')), wait(m.get('owner')), wait(m.get('format'))]);
  nodes.clear(); base.clear();
  for (const n of all) nodes.set(n.id, n);
  ids.forEach((id, i) => base.set(id, common[i]));
  rev = r; since = from || 0; owner = who || null;
  // Notes reçues par une version qui ignorait les dossiers : on relit tout le serveur une fois.
  if (format !== 2) { since = 0; base.forEach((b, id) => { if (b.rev) { b.rev = -1; dirtyBase.add(id); } }); }
  titles = null;
  audit();
}
// Un autre onglet a pu modifier les notes : on relit la base en revenant ici.
async function refresh() {
  if (reader) return;
  await flush();
  if (await wait(db.transaction('meta').objectStore('meta').get('rev')) === rev) return;
  await load();
  past = []; future = [];
  if (!N(cur)) cur = ROOT;
  if (!N(active)) active = null;
  if (active) edit(...caret()); else render();
}

/* ───────── Modifications et historique ───────── */
let past = [], future = [], tx = null;
const touch = id => { if (!tx.before.has(id)) tx.before.set(id, copy(N(id))); return N(id); };
function create(props) {
  const n = blank({ id: uid(), ...props });
  tx.before.set(n.id, undefined);
  nodes.set(n.id, n);
  return n.id;
}
// fn modifie l'arbre via touch/create et peut renvoyer [id, début, fin] : où placer le curseur.
function change(fn, merge) {
  if (reader) return;
  tx = { before: new Map(), cur, from: caret() };
  let to;
  try { to = fn(); } catch (e) { swap(tx.before); tx = null; throw e; }
  const t = tx, now = Date.now(), ids = [...t.before.keys()];
  tx = null;
  if (ids.length) {
    titles = null;
    for (const id of ids) if (N(id)) N(id).at = now;
    t.after = new Map(ids.map(id => [id, copy(N(id))]));
    t.to = to || caret();
    const last = past.at(-1);
    if (merge && last && last.merge === merge && now - last.when < 900 && !future.length) {
      t.after.forEach((n, id) => last.after.set(id, n));
      last.when = now; last.to = t.to;
    } else {
      past.push({ ...t, merge, when: now });
      if (past.length > 500) past.shift();
    }
    future = [];
    save(ids);
  }
  if (merge) return;
  to ? edit(...to) : render();
}
function swap(map) {
  map.forEach((n, id) => n ? nodes.set(id, copy(n)) : nodes.delete(id));
  titles = null;
  save(map.keys());
}
function travel(from, to, side, spot) {
  if (reader) return;
  const t = from.pop();
  if (!t) return;
  swap(t[side]);
  to.push(t);
  const view = N(t.cur) ? t.cur : ROOT;
  if (view !== cur) go(view);
  sel = null;
  const at = t[spot];
  if (at && N(at[0])) edit(...at); else { active = null; render(); }
}
const undo = () => travel(past, future, 'before', 'from');
const redo = () => travel(future, past, 'after', 'to');

/* ───────── Arbre ───────── */
const isBox = id => id === ROOT || !!N(id)?.folder; // contient des documents
const isDoc = id => id !== ROOT && isBox(N(id).up); // document ou dossier
const boxOf = id => path(id).reverse().find(isBox);
const index = id => N(N(id).up).kids.indexOf(id);
const path = id => { const p = []; for (let i = id; i; i = N(i)?.up) p.unshift(i); return p; };
const inside = (id, top) => path(id).includes(top);
const detach = id => { touch(N(id).up).kids.splice(index(id), 1); };
const attach = (id, up, i) => { touch(id).up = up; touch(up).kids.splice(i, 0, id); };
function remove(id) {
  detach(id);
  (function wipe(i) { touch(i).kids.forEach(wipe); nodes.delete(i); })(id);
}
// Puces visibles sous la vue courante, avec leur profondeur.
function visible() {
  const out = [];
  if (isBox(cur)) return out;
  (function walk(id, d) { for (const k of isMap(id) ? quarters(id) : N(id).kids) { out.push({ id: k, d }); if (!N(k).fold) walk(k, d + 1); } })(cur, 1);
  return out;
}
function neighbor(id, step) {
  const all = visible().map(v => v.id).filter(i => !isFixed(i));
  if (cur !== ROOT && !isFixed(cur)) all.unshift(cur);
  return all[all.indexOf(id) + step];
}
// Branche détachée, pour copier, coller et importer.
const toSpec = id => { const { text, done, fold, folder, imgs, links, kids } = copy(N(id)); return { text, done, fold, folder, imgs, links, kids: kids.map(toSpec) }; };
function fromSpec(spec, up, i) {
  const { kids = [], ...rest } = spec;
  const id = create({ ...rest, imgs: [...rest.imgs || []], links: { ...rest.links }, up });
  touch(up).kids.splice(i ?? N(up).kids.length, 0, id);
  kids.forEach(k => fromSpec(k, id));
  return id;
}
const after = id => id === cur ? [cur, 0] : [N(id).up, index(id) + 1];

/* ───────── Mise en forme ───────── */
const RX = /(?<fence>```[\s\S]+?```)|(?<code>`[^`\n]+`)|(?<hl>==(?:\{(?<col>[vrbo])\})?(?=[^\s=])(?<hin>[\s\S]*?\S)==)|(?<bold>\*\*(?=\S)(?<bin>[\s\S]*?\S)\*\*)|(?<ital>__(?=\S)(?<iin>[\s\S]*?\S)__)|(?<strike>~~(?=\S)(?<sin>[\s\S]*?\S)~~)|(?<link>!?\[(?<lt>[^\]\n]*)\]\((?<url>https?:\/\/[^)\s]+)\))|(?<ref>\[\[(?<rl>[^\[\]\n]+)\]\])|(?<auto>https?:\/\/[^\s<>]*[^\s<>.,;:!?)\]'"»=*~])|(?<tag>(?<![^\s(])#[\p{L}\p{N}_-]+)/gu;
const REF = /\[\[([^\[\]\n]+)\]\]/g;

// Découpe un texte en morceaux { t, s, e } où s et e sont des positions dans le texte brut.
function parse(src, base = 0) {
  const out = [];
  let p = 0;
  for (const m of src.matchAll(RX)) {
    const g = m.groups, s = base + m.index, e = s + m[0].length;
    if (m.index > p) out.push({ t: 'txt', s: base + p, e: s });
    p = m.index + m[0].length;
    const nest = (t, pre, post, inner) => out.push({ t, s, e, is: s + pre, ie: e - post, col: g.col || '', kids: parse(inner, s + pre) });
    if (g.hl) nest('hl', g.col ? 5 : 2, 2, g.hin);
    else if (g.bold) nest('bold', 2, 2, g.bin);
    else if (g.ital) nest('ital', 2, 2, g.iin);
    else if (g.strike) nest('strike', 2, 2, g.sin);
    else if (g.fence) out.push({ t: 'fence', s, e });
    else if (g.code) out.push({ t: 'code', s, e });
    else if (g.link) out.push({ t: g.link[0] === '!' ? 'img' : 'link', s, e, label: g.lt, url: g.url });
    else if (g.ref) out.push({ t: 'ref', s, e, label: g.rl });
    else if (g.auto) out.push({ t: 'link', s, e, label: g.auto, url: g.auto });
    else out.push({ t: 'tag', s, e });
  }
  if (p < src.length) out.push({ t: 'txt', s: base + p, e: base + src.length });
  return out;
}
const fenceBody = raw => { const m = /^```(?:[\w+#-]*\n)?([\s\S]*?)\n?```$/.exec(raw); return m ? m[1] : raw; };

const plainCache = new WeakMap();
function plain(id) {
  const n = N(id), c = plainCache.get(n);
  if (c && c.text === n.text) return c.out;
  const flat = list => list.map(k => k.kids ? flat(k.kids)
    : k.t === 'fence' ? fenceBody(n.text.slice(k.s, k.e))
    : k.t === 'code' ? n.text.slice(k.s + 1, k.e - 1)
    : k.label != null ? k.label || (k.t === 'link' ? k.url : '') : n.text.slice(k.s, k.e)).join('');
  const out = flat(parse(n.text));
  plainCache.set(n, { text: n.text, out });
  return out;
}
const title = id => id === ROOT ? 'Mes notes' : plain(id).trim().split('\n')[0] || (N(id).imgs.length ? 'Image' : 'Sans titre');
const trail = id => way(id).slice(1, -1).map(title).join(' / ');

/* Liens entre notes */
let titles = null;
const labelOf = id => title(id).replace(/[\[\]]/g, '').trim().slice(0, 60) || 'Sans titre';
function resolve(n, label) {
  const id = Object.hasOwn(n.links, label) ? n.links[label] : null;
  if (N(id)) return id;
  if (!titles) { titles = new Map(); nodes.forEach((_, i) => { if (i !== ROOT && !titles.has(labelOf(i))) titles.set(labelOf(i), i); }); }
  return titles.get(label.trim());
}
function bind(n, id) { // libellé libre pour viser id depuis n
  let label = labelOf(id);
  while (Object.hasOwn(n.links, label) && n.links[label] !== id && N(n.links[label])) label += '′';
  n.links[label] = id;
  return label;
}
// Si une note visée a changé de titre, le [[libellé]] suit au moment où l'on rouvre la ligne.
function relabel(n) {
  for (const [label, id] of Object.entries(n.links)) {
    if (!N(id) || !n.text.includes(`[[${label}]]`) || label.replace(/′+$/, '') === labelOf(id)) continue;
    delete n.links[label];
    n.text = n.text.replaceAll(`[[${label}]]`, () => `[[${bind(n, id)}]]`);
    save([n.id]);
  }
}

/* Rendu de lecture : chaque bout de texte retient sa position brute dans data-o. */
function view(n) {
  const src = n.text, frag = document.createDocumentFragment();
  const span = (s, e, cls) => { const x = el('span', cls, src.slice(s, e)); x.dataset.o = s; return x; };
  const atom = (x, s) => { x.dataset.o = s; x.dataset.atom = 1; return x; };
  const put = (list, into) => list.forEach((k, i) => {
    let x;
    if (k.t === 'txt') x = span(k.s + (list[i - 1]?.t === 'fence' && src[k.s] === '\n' ? 1 : 0), k.e);
    else if (k.t === 'hl') put(k.kids, x = el('mark', k.col || 'y'));
    else if (k.t === 'bold') put(k.kids, x = el('strong'));
    else if (k.t === 'ital') put(k.kids, x = el('em'));
    else if (k.t === 'strike') put(k.kids, x = el('s'));
    else if (k.t === 'code') { x = el('code'); x.append(span(k.s + 1, k.e - 1)); }
    else if (k.t === 'fence') {
      const raw = src.slice(k.s, k.e), body = fenceBody(raw), o = k.s + raw.indexOf(body, 3);
      x = el('pre');
      const copyBtn = el('button', 'copy', 'Copier');
      copyBtn.dataset.copy = body;
      x.append(span(o, o + body.length), copyBtn);
    }
    else if (k.t === 'link') { x = atom(el('a', '', k.label || k.url), k.s); x.href = x.title = k.url; x.target = '_blank'; x.rel = 'noopener noreferrer'; }
    else if (k.t === 'img') { x = atom(el('img'), k.s); x.src = k.url; x.alt = k.label; x.loading = 'lazy'; x.referrerPolicy = 'no-referrer'; }
    else if (k.t === 'ref') {
      const id = resolve(n, k.label);
      x = atom(el('a', id ? 'ref' : 'lost', id ? labelOf(id) : k.label), k.s);
      if (id) { x.href = '#' + id; x.dataset.go = id; } else x.title = 'Cette note n\'existe pas encore';
    }
    else { x = atom(el('span', 'tag', src.slice(k.s, k.e)), k.s); x.dataset.tag = x.textContent; }
    into.append(x);
  });
  put(parse(src), frag);
  return frag;
}
// Miroir de l'éditeur : même texte au caractère près, marqueurs compris.
function paint() {
  const src = ta.value, out = document.createDocumentFragment();
  const mk = (s, e) => el('span', 'mk', src.slice(s, e));
  const put = (list, into) => list.forEach(k => {
    if (k.t === 'txt') return into.append(src.slice(k.s, k.e));
    if (k.kids) {
      const x = el(k.t === 'hl' ? 'mark' : 'span', k.t === 'hl' ? k.col || 'y' : k.t);
      x.append(mk(k.s, k.is)); put(k.kids, x); x.append(mk(k.ie, k.e));
      return into.append(x);
    }
    if (k.t === 'link' && src[k.s] === '[') {
      const cut = k.s + 1 + k.label.length, x = el('span', 'lnk', k.label);
      return into.append(mk(k.s, k.s + 1), x, mk(cut, k.e));
    }
    into.append(el('span', { code: 'cod', tag: 'tag', fence: '' }[k.t] ?? 'lnk', src.slice(k.s, k.e)));
  });
  put(parse(src), out);
  out.append('\u200b');
  mirror.replaceChildren(out);
  ed.classList.toggle('code', src.startsWith('```'));
}

/* ───────── Affichage ───────── */
let cur = ROOT, active = null, sel = null, busy = false;
const list = $('#list'), titleRow = { text: $('#title .text'), imgs: $('#title .imgs'), row: $('#title') };
const rows = new Map();
const rowOf = id => id === cur ? titleRow : rows.get(id);

function build(id) {
  const r = { node: el('div', 'node'), row: el('div', 'row'), text: el('div', 'text'), imgs: el('div', 'imgs'), kids: el('div', 'kids') };
  const fold = el('button', 'fold'), dot = el('button', 'dot'), body = el('div', 'body'), more = el('button', 'more', '•••');
  r.node.dataset.id = id;
  fold.tabIndex = dot.tabIndex = more.tabIndex = -1;
  fold.setAttribute('aria-label', 'Replier ou déplier');
  dot.setAttribute('aria-label', 'Ouvrir cette puce');
  more.setAttribute('aria-label', 'Actions');
  body.append(r.text, r.imgs);
  r.row.append(fold, dot, body, more);
  r.node.append(r.row, r.kids);
  rows.set(id, r);
  return r;
}
function fill(r, id) {
  const n = N(id);
  if (active === id) {
    if (ed.parentNode !== r.text) r.text.replaceChildren(ed);
    r.sig = null;
  } else {
    let sig = n.text;
    if (sig.includes('[[')) for (const m of n.text.matchAll(REF)) { const t = resolve(n, m[1]); sig += '\0' + (t ? t + labelOf(t) : ''); }
    if (r.sig !== sig) { r.text.replaceChildren(view(n)); r.sig = sig; }
  }
  const pics = n.imgs.join();
  if (r.pics !== pics) {
    r.pics = pics;
    r.imgs.replaceChildren(...n.imgs.map(i => {
      const f = el('figure'), img = el('img'), x = el('button', '', '✕');
      img.alt = 'Image jointe'; img.dataset.zoom = 1;
      x.dataset.unpic = i; x.setAttribute('aria-label', "Retirer l'image");
      picture(i).then(u => { if (u) img.src = u; else img.alt = 'Image pas encore reçue sur cet appareil'; });
      f.append(img, x);
      return f;
    }));
  }
}
function draw(id) {
  const n = N(id), r = rows.get(id) || build(id), c = r.node.classList;
  c.toggle('done', n.done);
  c.toggle('has-kids', n.kids.length > 0);
  c.toggle('folded', n.fold && n.kids.length > 0);
  fill(r, id);
  sync(r.kids, n.fold ? [] : n.kids);
  return r.node;
}
function sync(box, ids) {
  let ref = box.firstChild;
  for (const id of ids) {
    const x = draw(id);
    if (ref && ref !== x && ref.nextSibling === x) { const gone = ref; ref = x; gone.remove(); }
    if (ref === x) ref = ref.nextSibling; else box.insertBefore(x, ref);
  }
  while (ref) { const next = ref.nextSibling; ref.remove(); ref = next; }
}
function render() {
  if (!N(cur)) return go(ROOT);
  const held = document.activeElement === ta && [ta.selectionStart, ta.selectionEnd];
  busy = true;
  if (cur === ROOT) { titleRow.text.textContent = 'Mes notes'; titleRow.imgs.replaceChildren(); titleRow.sig = titleRow.pics = null; }
  else fill(titleRow, cur);
  sync(list, isBox(cur) ? [] : isMap(cur) ? quarters(cur) : N(cur).kids);
  for (const [id, r] of rows) if (!r.node.isConnected) rows.delete(id);
  drawFrame();
  const picked = sel ? new Set(range()) : null;
  for (const [id, r] of rows) r.node.classList.toggle('sel', !!picked?.has(id));
  if (held && active && rowOf(active) && document.activeElement !== ta) { ta.focus({ preventScroll: true }); ta.setSelectionRange(...held); }
  busy = false;
  $('#keys').hidden = !active || !isTouch();
}
// Panneau, fil d'Ariane, rétroliens.
function drawFrame() {
  const here = path(cur), on = here.find(i => i !== ROOT && N(i).folder && N(i).fold && i !== cur) || here.filter(i => i === ROOT || isDoc(i)).at(-1);
  const tree = (ids, depth) => ids.flatMap(id => [docRow(id, depth, id === on), ...(N(id).folder && !N(id).fold ? tree(N(id).kids, depth + 1) : [])]);
  $('#docs').replaceChildren(docRow(ROOT, 0, on === ROOT), ...tree(N(ROOT).kids.filter(i => !isMap(i)), 0));
  const box = isBox(cur);
  $('#box').replaceChildren(...(box ? N(cur).kids.filter(i => !isMap(i)).map(id => docRow(id, 0, false)) : []));
  $('#empty').hidden = !box || N(cur).kids.length > 0;
  $('#add-folder').hidden = !box;
  $('#crumbs').replaceChildren(...way(cur).slice(reader ? 1 : 0, -1).map(id => { const b = el('button', '', title(id)); b.dataset.go = id; return b; }));
  $('#chip').hidden = !sharedFrom(cur);
  document.title = cur === ROOT ? 'Puce' : title(cur) + ' | Puce';
  $('#add').textContent = box ? '+ Nouveau document' : '+ Ajouter une puce';
  drawMap();
  const back = [];
  if (cur !== ROOT) nodes.forEach((n, id) => {
    if (id !== cur && n.text.includes('[[')) for (const m of n.text.matchAll(REF)) if (resolve(n, m[1]) === cur) { back.push(id); break; }
  });
  $('#back').hidden = !back.length;
  $('#back div').replaceChildren(...back.map(id => { const b = el('button', '', title(id)); b.dataset.show = id; b.append(el('small', '', trail(id))); return b; }));
}
// Une ligne du panneau ou de la page d'un dossier.
const FOLDER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6.5h6l2 2.5h9v9.5h-17z"/></svg>';
function docRow(id, depth, on) {
  const row = el('div', 'item' + (on ? ' on' : '')), b = el('button', 'doc', title(id)), n = N(id);
  row.style.setProperty('--depth', depth);
  b.dataset.go = id;
  if (on) b.setAttribute('aria-current', 'page');
  if (n.folder) {
    b.insertAdjacentHTML('afterbegin', FOLDER);
    const t = el('button', 'twist');
    t.dataset.twist = id;
    t.setAttribute('aria-label', n.fold ? 'Déplier le dossier' : 'Replier le dossier');
    t.setAttribute('aria-expanded', !n.fold);
    row.append(t);
  }
  row.append(b);
  if (id !== ROOT && !reader) { const m = el('button', 'more', '•••'); m.dataset.docmenu = id; m.setAttribute('aria-label', 'Actions sur ' + title(id)); row.append(m); }
  return row;
}
function twist(id, shut = !N(id).fold) { N(id).fold = shut; if (!reader) save([id]); render(); }
function go(id) {
  if (isQuarter(id) || isStore(id)) id = mapOf(id);
  if (!N(id)) id = ROOT;
  cur = id; active = null; sel = null;
  hidePops();
  busy = true; rows.clear(); list.replaceChildren(); titleRow.sig = titleRow.pics = undefined; busy = false;
  document.body.classList.remove('side-open');
  if (reader) { if (id === ROOT) cur = id = reader.top; }
  else localStorage.setItem('puce.last', id);
  const here = reader ? `s=${reader.token}/${id}` : id;
  if (location.hash.slice(1) !== here) location.hash = here;
  $('#main').scrollTop = 0;
  render();
}
// Montre une puce dans son contexte : on l'ouvre si elle a un contenu, sinon on ouvre son parent.
function show(id) {
  const n = N(id);
  if (isDoc(id) || isFixed(id) || n.kids.length) return go(id);
  go(n.up);
  const x = rows.get(id)?.node;
  if (!x) return;
  x.scrollIntoView({ block: 'center' });
  x.classList.add('flash');
  setTimeout(() => x.classList.remove('flash'), 1500);
}

/* ───────── Éditeur ───────── */
const ed = el('div', 'ed'), mirror = el('div', 'mirror'), ta = el('textarea');
ta.rows = 1; ta.spellcheck = true;
ta.setAttribute('aria-label', 'Texte de la puce');
mirror.setAttribute('aria-hidden', 'true');
ed.append(mirror, ta);
let goalX = null, mouseDown = false, lateBlur = false, lastColor = '';

const caret = () => active ? [active, ta.selectionStart, ta.selectionEnd] : null;
function edit(id, s = Infinity, e = s) {
  if (!N(id) || id === ROOT || isFixed(id) || reader) return render();
  if (active !== id) { relabel(N(id)); hidePops(); }
  active = id; sel = null;
  const len = N(id).text.length;
  if (ta.value !== N(id).text) ta.value = N(id).text;
  paint();
  render();
  if (!rowOf(id)) { active = null; return; }
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(Math.min(s, len), Math.min(e, len));
  reveal();
  updateBar();
}
// Garde le curseur visible, au-dessus du clavier tactile et de sa barre.
function reveal() {
  if (!active || document.activeElement !== ta) return;
  const r = caretRect(ta.selectionStart), m = $('#main'), v = visualViewport, low = (v ? v.offsetTop + v.height : innerHeight) - (isTouch() ? 56 : 0);
  if (r.top < 60) m.scrollTop -= 90 - r.top; else if (r.bottom > low - 30) m.scrollTop += r.bottom - low + 60;
}
const isTouch = () => document.body.classList.contains('touch');
function fitScreen() {
  const v = visualViewport, touch = matchMedia('(pointer: coarse)').matches || innerWidth <= 760;
  document.body.classList.toggle('touch', touch);
  document.documentElement.style.setProperty('--kb', (v ? Math.max(0, innerHeight - v.height - v.offsetTop) : 0) + 'px');
  reveal();
}
visualViewport?.addEventListener('resize', fitScreen);
visualViewport?.addEventListener('scroll', fitScreen);
addEventListener('resize', fitScreen);
function leave() { if (!active) return; active = null; hidePops(); render(); }
const setText = (text, s, e) => { const id = active; change(() => { touch(id).text = text; return [id, s, e]; }); };

ta.addEventListener('input', () => {
  const id = active;
  change(() => { touch(id).text = ta.value; }, 'type ' + id);
  paint();
  if (id === cur || isDoc(id)) drawFrame();
  suggest();
  updateBar();
});
// Les claviers tactiles n'envoient pas toujours les touches : on intercepte aussi l'effet demandé.
ta.addEventListener('beforeinput', e => {
  if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); comp ? accept() : enter(); }
  else if (e.inputType === 'deleteContentBackward' && !ta.selectionStart && !ta.selectionEnd && active !== cur) {
    const p = neighbor(active, -1);
    if (p) { e.preventDefault(); join(p, active); }
  }
});
ta.addEventListener('blur', () => {
  if (busy || !document.hasFocus()) return;
  if (mouseDown) lateBlur = true; else leave();
});

/* Position du curseur à l'écran, lue dans le miroir */
function caretRect(o) {
  const w = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT);
  for (let t; (t = w.nextNode());) {
    if (o < t.length) {
      const r = document.createRange();
      r.setStart(t, o); r.setEnd(t, o + 1);
      return r.getClientRects()[0] || r.getBoundingClientRect();
    }
    o -= t.length;
  }
  return mirror.getBoundingClientRect();
}
const onFirstLine = () => caretRect(ta.selectionStart).top < caretRect(0).top + 5;
const onLastLine = () => caretRect(ta.selectionEnd).top > caretRect(ta.value.length).top - 5;
function offsetAt(x, last) {
  const len = ta.value.length, y = caretRect(last ? len : 0).top;
  let best = last ? len : 0, gap = Infinity;
  for (let k = 0; k <= Math.min(len, 400); k++) {
    const o = last ? len - k : k, r = caretRect(o);
    if (Math.abs(r.top - y) > 5) break;
    if (Math.abs(r.left - x) < gap) { gap = Math.abs(r.left - x); best = o; }
  }
  return best;
}
function hop(step) {
  const id = neighbor(active, step);
  if (!id) return;
  const x = goalX ?? caretRect(ta.selectionStart).left;
  edit(id, 0);
  const o = offsetAt(x, step < 0);
  ta.setSelectionRange(o, o);
  goalX = x;
}

/* Opérations sur une ou plusieurs puces sœurs */
function indent(ids, back) {
  if (ids.some(isFixed)) return;
  const first = N(ids[0]), up = first.up, at = caret();
  if (back) {
    if (up === cur || up === ROOT || isFixed(up)) return;
    change(() => { let ref = up; for (const id of ids) { detach(id); attach(id, N(up).up, index(ref) + 1); ref = id; } return at; });
  } else {
    const prev = N(up).kids[index(ids[0]) - 1];
    if (!prev) return;
    change(() => { for (const id of ids) { detach(id); attach(id, prev, N(prev).kids.length); } touch(prev).fold = false; return at; });
  }
}
function shift(ids, step) {
  if (ids.some(isFixed)) return;
  const sibs = N(N(ids[0]).up).kids, other = step < 0 ? sibs[index(ids[0]) - 1] : sibs[index(ids.at(-1)) + 1], at = caret();
  if (!other) return;
  change(() => { const up = N(other).up; detach(other); attach(other, up, step < 0 ? index(ids.at(-1)) + 1 : index(ids[0])); return at; });
}
function check(ids) { if (ids.some(isFixed)) return; const on = !ids.every(i => N(i).done), at = caret(); change(() => { ids.forEach(i => { touch(i).done = on; }); return at; }); }
function fold(id) {
  if (!N(id).kids.length || id === cur || isFixed(id)) return;
  if (reader) { N(id).fold = !N(id).fold; return render(); }
  const at = caret(), hide = !N(id).fold && at && at[0] !== id && inside(at[0], id);
  change(() => { const n = touch(id); n.fold = !n.fold; return hide ? [id] : at; });
}
function drop(ids) {
  if (ids.some(i => isFixed(i) && !isMap(i))) return;
  const before = active && ids.includes(active) ? neighbor(ids[0], -1) : null;
  const up = N(ids[0]).up, lost = ids.some(i => inside(cur, i));
  const many = ids.length > 1 || N(ids[0]).kids.length > 0 || lost;
  sel = null;
  if (lost) go(up);
  change(() => { ids.forEach(remove); return before && before !== ROOT ? [before] : undefined; });
  if (many) toast(ids.length > 1 ? `${ids.length} puces supprimées` : 'Supprimé', 'Annuler', undo);
}
function moveTo(ids) {
  if (ids.some(isFixed)) return;
  const at = caret(), doc = isDoc(ids[0]), boxes = doc && [ROOT, ...[...nodes.keys()].filter(i => i !== ROOT && N(i).folder)].filter(i => i !== N(ids[0]).up && !ids.some(x => inside(i, x)));
  if (doc && !boxes.length) return toast("Crée d'abord un dossier où le ranger.");
  openPalette('Déplacer vers…', id => !ids.some(i => inside(id, i)) && id !== N(ids[0]).up && !N(id).folder && !isMap(id) && !isStore(N(id).up) || isDay(id) && id !== N(ids[0]).up, target => {
    if (!doc && ids.some(i => inside(cur, i))) go(N(ids[0]).up);
    sel = null; active = null;
    change(() => ids.forEach(i => { detach(i); attach(i, target, N(target).kids.length); if (N(target).fold) touch(target).fold = false; }));
    toast(`Déplacé dans ${title(target)}`, 'Annuler', undo);
  }, at, '', boxes);
}
// Fusionne la puce id à la fin de la puce p, juste au-dessus d'elle.
function join(p, id) {
  const a = N(p), n = N(id), empty = x => !x.text && !x.imgs.length && !x.kids.length;
  if (p === cur && !empty(n)) return;
  if (n.up !== a.up && isQuarter(n.up) && !empty(n)) return; // ne mélange pas deux trimestres
  change(() => {
    if (empty(a) && a.up === n.up) { remove(p); return [id, 0]; }
    if (empty(n)) { remove(id); return [p]; }
    const P = touch(p), kids = [...n.kids], at = P.text.length, where = n.up === p ? index(id) : P.kids.length;
    P.text += (P.text && n.text && (P.text + n.text).includes('```') ? '\n' : '') + n.text;
    P.imgs.push(...n.imgs);
    P.links = { ...n.links, ...P.links };
    detach(id);
    kids.forEach(k => { touch(k).up = p; });
    P.kids.splice(where, 0, ...kids);
    if (kids.length) P.fold = false;
    touch(id); nodes.delete(id);
    return [p, at];
  });
}
const openFence = (text, pos) => (text.slice(0, pos).match(/```/g) || []).length % 2 === 1;

function enter() {
  if (isBox(cur)) return leave();
  const id = active, n = N(id), s = ta.selectionStart, e = ta.selectionEnd, text = n.text;
  if (openFence(text, s)) {
    const open = !text.slice(e).includes('```');
    return setText(text.slice(0, s) + '\n' + (open ? '\n```' : '') + text.slice(e), s + 1);
  }
  if (id !== cur && !text && !n.imgs.length && !n.kids.length && n.up !== cur && !isFixed(n.up) && N(n.up).kids.at(-1) === id) return indent([id], true);
  change(() => {
    if (s === 0 && e === 0 && text && id !== cur) { create0(N(id).up, index(id)); return [id, 0]; }
    touch(id).text = text.slice(0, s);
    const into = id === cur || (n.kids.length && !n.fold);
    const k = into ? create0(id, 0) : create0(n.up, index(id) + 1);
    Object.assign(N(k), { text: text.slice(e), links: { ...n.links } });
    return [k, 0];
  });
}
const create0 = (up, i) => fromSpec({ text: '' }, up, i);

/* Surligneur et mise en forme */
// Élargit la sélection pour ne jamais couper un morceau déjà mis en forme.
function snap(s, e) {
  const src = ta.value;
  while (s < e && /\s/.test(src[s])) s++;
  while (e > s && /\s/.test(src[e - 1])) e--;
  (function walk(list) {
    for (const k of list) {
      if (k.t === 'txt' || k.e <= s || k.s >= e) continue;
      if (k.kids && s >= k.is && e <= k.ie) { walk(k.kids); continue; }
      if (k.s >= s && k.e <= e) continue;
      s = Math.min(s, k.s); e = Math.max(e, k.e);
    }
  })(parse(src));
  return [s, e];
}
function highlight(col) {
  let src = ta.value, [s, e] = [ta.selectionStart, ta.selectionEnd];
  const marks = [];
  (function walk(l) { for (const k of l) { if (k.t === 'hl') marks.push(k); if (k.kids) walk(k.kids); } })(parse(src));
  const hit = marks.filter(k => k.s < e && k.e > s);
  if (s === e && !hit.length) return;
  const same = hit.length === 1 && hit[0].col === col && s >= hit[0].s && e <= hit[0].e;
  for (const k of hit) { s = Math.min(s, k.is); e = Math.max(e, k.ie); }
  // Retire les anciens marqueurs, de la fin vers le début.
  const cuts = hit.flatMap(k => [[k.s, k.is], [k.ie, k.e]]).sort((a, b) => b[0] - a[0]);
  for (const [a, b] of cuts) { src = src.slice(0, a) + src.slice(b); if (a < s) s -= b - a; if (a < e) e -= b - a; }
  lastColor = col;
  if (same) return setText(src, s, e);
  ta.value = src;
  [s, e] = snap(s, e);
  if (s === e) return setText(src, s, e);
  const open = col ? `=={${col}}` : '==';
  setText(src.slice(0, s) + open + src.slice(s, e) + '==' + src.slice(e), s + open.length, e + open.length);
}
function wrap(m) {
  const src = ta.value, L = m.length;
  let s = ta.selectionStart, e = ta.selectionEnd;
  if (s !== e) [s, e] = snap(s, e);
  const has = (a, b) => src.slice(a, a + L) === m && src.slice(b - L, b) === m && b - a >= 2 * L;
  if (s !== e && has(s - L, e + L)) return setText(src.slice(0, s - L) + src.slice(s, e) + src.slice(e + L), s - L, e - L);
  if (s !== e && has(s, e)) return setText(src.slice(0, s) + src.slice(s + L, e - L) + src.slice(e), s, e - 2 * L);
  setText(src.slice(0, s) + m + src.slice(s, e) + m + src.slice(e), s + L, e + L);
}
function updateBar() {
  const bar = $('#bar'), s = ta.selectionStart, e = ta.selectionEnd;
  offerLabel();
  if (!active || s === e || mouseDown || document.activeElement !== ta || openFence(ta.value, s)) { bar.hidden = true; return; }
  bar.hidden = false;
  if (isTouch()) bar.style.left = bar.style.top = ''; else place(bar, caretRect(s), true);
}
function place(pop, r, above) {
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let y = above ? r.top - h - 8 : r.bottom + 6;
  if (above && y < 8) y = r.bottom + 8;
  if (!above && y + h > innerHeight - 8) y = Math.max(8, r.top - h - 6);
  pop.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  pop.style.top = y + 'px';
}
function hidePops() { for (const p of ['#bar', '#menu', '#complete', '#pill']) $(p).hidden = true; comp = null; }

/* Suggestions après [[ */
let comp = null;
function suggest() {
  const box = $('#complete'), pos = ta.selectionStart, m = /\[\[([^\[\]\n]*)$/.exec(ta.value.slice(0, pos));
  if (!m || openFence(ta.value, pos)) { box.hidden = true; comp = null; return; }
  const q = m[1].trim(), items = find(q, id => id !== active, 7).map(id => ({ id, name: title(id), where: trail(id) }));
  if (q && !items.some(i => i.name === q)) items.push({ make: q, name: `Créer le document « ${q} »` });
  comp = { items, i: 0, from: pos - m[0].length };
  box.replaceChildren(...items.map((it, i) => {
    const b = el('button', i ? '' : 'pick', it.name);
    b.dataset.comp = i;
    if (it.where) b.title = it.where;
    return b;
  }));
  box.hidden = !items.length;
  if (!items.length) comp = null; else place(box, caretRect(comp.from));
}
function accept(i = comp.i) {
  const { items, from } = comp, it = items[i], id = active, src = ta.value, pos = ta.selectionStart;
  const rest = src.slice(pos).replace(/^\]\]/, '');
  hidePops();
  change(() => {
    const target = it.id || fromSpec({ text: it.make }, ROOT), n = touch(id);
    const link = `[[${bind(n, target)}]]`;
    n.text = src.slice(0, from) + link + rest;
    return [id, from + link.length];
  });
}

/* Libellé d'un lien : [libellé](adresse) */
// Liens d'un texte. Pour « Titre https://… », hint est le titre déjà écrit devant l'adresse et from sa position.
function linksIn(text) {
  const out = [];
  (function walk(l) {
    l.forEach((k, i) => {
      if (k.kids) return walk(k.kids);
      if (k.t !== 'link') return;
      const link = { ...k, named: text[k.s] === '[' && !!k.label && k.label !== k.url }, prev = l[i - 1];
      if (text[k.s] !== '[' && prev?.t === 'txt') {
        const raw = text.slice(prev.s, prev.e), nl = raw.lastIndexOf('\n') + 1, hint = raw.slice(nl).replace(/[\s:–—→|>-]+$/, '').trim();
        if (hint && hint.length <= 120 && (nl || i === 1 || text[prev.s - 1] === '\n')) Object.assign(link, { hint, from: prev.s + raw.indexOf(hint, nl) });
      }
      out.push(link);
    });
  })(parse(text));
  return out;
}
const linkText = (label, url) => `[${label.replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s+/g, ' ').trim()}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
function relink(text, k, label) {
  const words = s => lower(s).match(/[\p{L}\p{N}]{3,}/gu) || [], known = new Set(words(k.hint || ''));
  // Le titre écrit devant l'adresse devient le libellé ; un libellé sans rapport le laisse en place.
  const takes = label && k.hint && (label === k.hint || words(label).some(w => known.has(w)));
  const head = text.slice(0, takes ? k.from : k.s), tail = text.slice(k.e);
  if (!label) return head + (/^(\s|$)/.test(tail) ? k.url : `[](${k.url})`) + tail;
  return head + (head.endsWith('!') ? ' ' : '') + linkText(label, k.url) + tail; // ![…](…) serait une image
}
const linkAt = () => active && linksIn(ta.value).find(k => ta.selectionStart >= k.s && /^[^\S\n]*$/.test(ta.value.slice(k.e, Math.max(k.e, ta.selectionStart))));
function offerLabel() {
  const pill = $('#pill'), s = ta.selectionStart;
  const k = s === ta.selectionEnd && !mouseDown && !comp && $('#menu').hidden && document.activeElement === ta && linkAt();
  pill.hidden = !k;
  if (!k) return;
  pill.firstElementChild.textContent = k.named ? 'Modifier le libellé' : 'Ajouter un libellé';
  const a = caretRect(k.s), b = caretRect(k.e - 1), v = visualViewport, low = (v ? v.offsetTop + v.height : innerHeight) - (isTouch() ? 56 : 0);
  place(pill, { left: caretRect(Math.min(s, k.e - 1)).left - 20, top: a.top, bottom: b.bottom }, b.bottom + pill.offsetHeight + 10 > low);
}
let naming = null;
function openLabel(id, k) {
  naming = { id, k, text: N(id).text, back: caret() };
  hidePops();
  const box = $('#l-name');
  box.value = k.named ? k.label : k.hint || '';
  $('#label h2').textContent = k.named ? 'Modifier le libellé' : 'Ajouter un libellé';
  $('#label .url').textContent = k.url;
  previewLabel();
  $('#label').showModal();
  box.focus(); box.select();
}
function previewLabel() { const { id, k, text } = naming; $('#label .seen').replaceChildren(view({ text: relink(text, k, $('#l-name').value.trim()), links: N(id)?.links || {} })); }
// « ?. » : une page plus ancienne n'a pas encore cette fenêtre.
$('#l-name')?.addEventListener('input', previewLabel);
$('#label form')?.addEventListener('submit', e => {
  e.preventDefault();
  const { id, k, text } = naming, now = N(id)?.text, label = $('#l-name').value.trim();
  const link = now === text ? k : now != null && linksIn(now).find(x => x.url === k.url); // reçu d'un autre appareil entre-temps
  naming.back = null; active = null;
  $('#label').close();
  if (!link) return toast('Ce lien a été modifié ou supprimé entre-temps.');
  const next = relink(now, link, label);
  if (next === now) return render();
  change(() => { touch(id).text = next; });
});
$('#label')?.addEventListener('close', () => { if (naming?.back) edit(...naming.back); naming = null; });

/* ───────── Clavier ───────── */
ta.addEventListener('keydown', e => {
  if (e.isComposing) return;
  const k = e.key, ctrl = e.ctrlKey || e.metaKey, { selectionStart: s, selectionEnd: t, value: v } = ta, id = active;
  const did = fn => { e.preventDefault(); e.stopPropagation(); fn?.(); };
  if (comp) {
    if (k === 'ArrowDown' || k === 'ArrowUp') return did(() => {
      comp.i = (comp.i + (k === 'ArrowDown' ? 1 : -1) + comp.items.length) % comp.items.length;
      [...$('#complete').children].forEach((b, i) => b.classList.toggle('pick', i === comp.i));
    });
    if (k === 'Enter' || k === 'Tab') return did(() => accept());
    if (k === 'Escape') return did(hidePops);
  }
  if (k !== 'ArrowUp' && k !== 'ArrowDown') goalX = null;
  if (ctrl && !e.altKey) {
    if (k.toLowerCase() === 'b') return did(() => wrap('**'));
    if (k.toLowerCase() === 'i') return did(() => wrap('__'));
    if (k.toLowerCase() === 'h' && e.shiftKey) return did(() => highlight(lastColor));
  }
  if (id !== cur && blockKey(e, [id])) return;
  if (e.altKey && k === 'ArrowRight') return did(() => { if (id !== cur) { go(id); edit(id, s, t); } });
  if (e.altKey && k === 'ArrowLeft') return did(() => up(id, s));
  if (ctrl || e.altKey) return;
  if (k === 'Enter') return did(() => e.shiftKey ? setText(v.slice(0, s) + '\n' + v.slice(t), s + 1) : enter());
  if (k === 'Tab') return did(() => {
    if (openFence(v, s)) { if (!e.shiftKey) setText(v.slice(0, s) + '  ' + v.slice(t), s + 2); }
    else if (id !== cur) indent([id], e.shiftKey);
  });
  if (k === 'Escape') return did(() => id === cur ? leave() : pick(id, id));
  if (k === 'Backspace' && !s && !t && id !== cur) return did(() => { const p = neighbor(id, -1); if (p) join(p, id); });
  if (k === 'Delete' && s === t && t === v.length) { const n = neighbor(id, 1); if (n) did(() => join(id, n)); return; }
  if (k === 'ArrowUp' && onFirstLine()) { if (e.shiftKey) { if (id !== cur) did(() => pick(id, id)); } else did(() => hop(-1)); return; }
  if (k === 'ArrowDown' && onLastLine()) { if (e.shiftKey) { if (id !== cur) did(() => pick(id, id)); } else did(() => hop(1)); return; }
  if (e.shiftKey || s !== t) return;
  if (k === 'ArrowLeft' && !s) { const p = neighbor(id, -1); if (p) did(() => edit(p)); }
  if (k === 'ArrowRight' && s === v.length) { const n = neighbor(id, 1); if (n) did(() => edit(n, 0)); }
});
function up(id, s) { if (cur === ROOT) return; const was = cur; go(way(cur).at(-2)); edit(id && rowOf(id) ? id : was, s); }

// Raccourcis communs à la ligne en cours et à une sélection de puces.
function blockKey(e, ids) {
  const k = e.key, low = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  let fn;
  if (ctrl && !e.altKey && k === 'ArrowUp') fn = () => shift(ids, -1);
  else if (ctrl && !e.altKey && k === 'ArrowDown') fn = () => shift(ids, 1);
  else if (e.altKey && e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) fn = () => shift(ids, k === 'ArrowUp' ? -1 : 1);
  else if (ctrl && k === 'Enter') fn = () => check(ids);
  else if (ctrl && !e.altKey && (k === '.' || k === ';')) fn = () => fold(ids[0]);
  else if (ctrl && e.shiftKey && k === 'Backspace') fn = () => drop(ids);
  else if (ctrl && e.shiftKey && low === 'm') fn = () => moveTo(ids);
  if (fn) { e.preventDefault(); e.stopPropagation(); fn(); }
  return !!fn;
}

/* Sélection de plusieurs puces : a est l'ancre, b l'extrémité mobile */
function range() {
  const pa = path(sel.a), pb = path(sel.b);
  let i = 0;
  while (pa[i] && pa[i] === pb[i]) i++;
  if (!pa[i] || !pb[i]) return [pa[i - 1]];
  const kids = N(pa[i - 1]).kids, [x, y] = [kids.indexOf(pa[i]), kids.indexOf(pb[i])].sort((m, n) => m - n);
  return kids.slice(x, y + 1);
}
function pick(a, b) { if (reader) return; active = null; hidePops(); sel = { a, b }; busy = true; ta.blur(); busy = false; getSelection().removeAllRanges(); render(); }
function stretch(step) {
  const { a, b } = sel, sibs = N(N(b).up).kids, i = index(b);
  let next = sibs[i + step];
  if (!next && step < 0) next = N(b).up;
  if (!next && step > 0) { const all = visible().map(v => v.id); next = all.slice(all.indexOf(b) + 1).find(x => !inside(x, b)); }
  if (next && next !== cur && next !== ROOT && !isFixed(next)) pick(a, next);
}
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  const k = e.key, low = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  const did = fn => { e.preventDefault(); fn(); };
  if (ctrl && !e.altKey && !e.shiftKey && (low === 'k' || low === 'f')) return did(search);
  if (ctrl && !e.altKey && low === 'z') return did(e.shiftKey ? redo : undo);
  if (ctrl && !e.altKey && low === 'y') return did(redo);
  if (!$('#menu').hidden && k === 'Escape') return did(hidePops);
  if (e.target === ta) return;
  if (!sel) { if (e.altKey && k === 'ArrowLeft') did(() => up()); return; }
  const ids = range();
  if (blockKey(e, ids)) return;
  if (k === 'Tab') return did(() => indent(ids, e.shiftKey));
  if (k === 'Delete' || k === 'Backspace') return did(() => drop(ids));
  if (k === 'Escape') return did(() => { sel = null; render(); });
  if (k === 'Enter') return did(() => edit(ids[0]));
  if (k === 'ArrowUp' || k === 'ArrowDown') return did(() => {
    const step = k === 'ArrowUp' ? -1 : 1;
    if (e.shiftKey) return stretch(step);
    const to = neighbor(step < 0 ? ids[0] : ids.at(-1), step);
    edit(to && to !== ROOT ? to : ids[0]);
  });
});

/* ───────── Copier, coller ───────── */
let clip = null;
const outline = (spec, depth = 0) => [
  '\t'.repeat(depth) + '- ' + spec.text.split('\n').join('\n' + '\t'.repeat(depth) + '  '),
  ...spec.kids.map(k => outline(k, depth + 1)),
].join('\n');
for (const type of ['copy', 'cut']) document.addEventListener(type, e => {
  if (!sel || document.querySelector('dialog[open]')) return;
  const ids = range(), specs = ids.map(toSpec), text = specs.map(s => outline(s)).join('\n');
  clip = { text, specs };
  e.clipboardData.setData('text/plain', text);
  e.preventDefault();
  if (type === 'cut') drop(ids);
});
const sameText = (a, b) => a.replace(/\r/g, '') === b.replace(/\r/g, '');

// Transforme un texte indenté en puces. Les blocs ``` restent entiers.
function parseOutline(text) {
  const top = { kids: [] }, stack = [{ w: -1, n: top }];
  let code = null;
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (code) { code.n.text += '\n' + line.slice(Math.min(code.w, line.search(/\S|$/))); if (line.includes('```')) code = null; continue; }
    if (!line.trim()) continue;
    const m = /^(\s*)(?:[-*•◦▪]\s+)?(?:\[([ xX])\]\s+)?(.*)$/.exec(line), w = m[1].replace(/\t/g, '    ').length;
    const n = { text: m[3].trimEnd(), done: /x/i.test(m[2] || ''), kids: [] };
    while (stack.at(-1).w >= w) stack.pop();
    stack.at(-1).n.kids.push(n);
    stack.push({ w, n });
    if ((line.match(/```/g) || []).length % 2) code = { n, w: m[1].length };
  }
  return top.kids;
}
document.addEventListener('paste', e => {
  if (document.querySelector('dialog[open]')) return;
  const data = e.clipboardData, pics = [...data.files].filter(f => f.type.startsWith('image/'));
  const text = data.getData('text/plain');
  if (pics.length && !text) { e.preventDefault(); return addImages(pics, active); }
  const id = active || (sel && range().at(-1));
  if (!id || !text || isFixed(id)) return;
  const s = ta.selectionStart, t = ta.selectionEnd, v = ta.value;
  if (active && s !== t && /^https?:\/\/\S+$/.test(text.trim()) && !v.slice(s, t).includes('\n')) {
    e.preventDefault();
    const link = linkText(v.slice(s, t), text.trim());
    return setText(v.slice(0, s) + link + v.slice(t), s + link.length);
  }
  const mine = clip && sameText(clip.text, text);
  if (!mine && (!text.trim().includes('\n') || (active && openFence(v, s)))) return;
  e.preventDefault();
  const specs = mine ? clip.specs : parseOutline(text);
  if (!specs.length) return;
  change(() => {
    let [where, i] = after(id), last;
    for (const spec of specs) last = fromSpec(spec, where, i++);
    const n = N(id);
    if (id !== cur && !n.text && !n.kids.length && !n.imgs.length) remove(id);
    return [last];
  });
});

/* ───────── Images ───────── */
const urls = new Map();
async function picture(id) {
  if (!urls.has(id)) {
    let blob = db && !reader && (await wait(db.transaction('images').objectStore('images').get(id)))?.blob;
    if (!blob) {
      blob = await fetchPicture(id);
      if (!blob) { missing.add(id); return null; }
      if (!reader) { const t = db.transaction(['images', 'sent'], 'readwrite'); t.objectStore('images').put({ blob }, id); t.objectStore('sent').put(1, id); }
    }
    if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  }
  return urls.get(id);
}
// Ramène les grandes photos à 2000 px pour économiser la place et le réseau.
async function shrink(file) {
  if (file.type === 'image/gif') return file;
  const bmp = await createImageBitmap(file), k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  if (k === 1 && file.size < 1.5e6 && /png|jpeg|webp|avif/.test(file.type)) return file;
  const c = el('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, ko) => c.toBlob(b => b ? ok(b) : ko(Error('image')), 'image/jpeg', .86));
}
async function addImages(files, id) {
  if (reader) return;
  if (isBox(id || cur)) return toast("Ouvre d'abord un document pour y mettre l'image.");
  if (isMap(id || cur) || isQuarter(id || cur)) return toast("Ouvre d'abord un jour ou un mois pour y mettre l'image.");
  const ids = [];
  try { files = await Promise.all(files.map(shrink)); }
  catch (e) { console.error(e); return toast("Ce format d'image n'est pas lisible ici. Essaie en JPEG ou en PNG."); }
  try {
    const t = db.transaction('images', 'readwrite');
    for (const f of files) { const i = uid(); t.objectStore('images').put({ blob: f }, i); ids.push(i); }
    await finished(t);
  } catch (e) { console.error(e); return toast("L'image n'a pas pu être enregistrée : l'espace du navigateur est peut-être plein."); }
  const at = caret();
  change(() => {
    if (!N(id) || id === ROOT) id = fromSpec({ text: '' }, cur);
    touch(id).imgs.push(...ids);
    return at;
  });
}
addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => {
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  e.preventDefault();
  const pics = files.filter(f => f.type.startsWith('image/'));
  if (!pics.length) return toast('Seules les images peuvent être déposées ici. Pour un fichier OPML, utilise Importer.');
  addImages(pics, e.target.closest?.('.node')?.dataset.id || (e.target.closest?.('#title') && cur));
});
async function sweepImages() { // efface les images qu'aucune puce n'utilise plus
  const used = new Set([...nodes.values()].flatMap(n => n.imgs));
  const s = db.transaction('images', 'readwrite').objectStore('images');
  for (const k of await wait(s.getAllKeys())) if (!used.has(k)) s.delete(k);
}

/* ───────── Recherche ───────── */
const lower = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function find(q, ok = () => true, max = 40) {
  const words = lower(q).split(/\s+/).filter(Boolean);
  if (!words.length) {
    const docs = [...nodes.keys()].filter(i => i !== ROOT && isDoc(i) && !N(i).folder && ok(i));
    const recent = [...nodes.values()].filter(n => n.id !== ROOT && !isDoc(n.id) && !isFixed(n.id) && n.text && ok(n.id)).sort((a, b) => b.at - a.at);
    return [...docs, ...recent.map(n => n.id)].slice(0, Math.min(max, docs.length + 6));
  }
  const hits = [];
  nodes.forEach((n, id) => {
    if (id === ROOT || isStore(id) || !ok(id)) return;
    const t = lower(plain(id));
    if (!words.every(w => t.includes(w))) return;
    hits.push({ id, score: (isDoc(id) ? 4 : 0) + (t.startsWith(words[0]) ? 2 : 0) + (n.kids.length ? 1 : 0), at: n.at });
  });
  return hits.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, max).map(h => h.id);
}
function marked(text, q) {
  const chars = [...text], low = chars.map(lower), flat = low.join(''), on = new Array(chars.length).fill(false);
  for (const w of lower(q).split(/\s+/).filter(Boolean)) {
    const a = flat.indexOf(w);
    if (a < 0) continue;
    let p = 0;
    low.forEach((c, i) => { if (p < a + w.length && p + c.length > a) on[i] = true; p += c.length; });
  }
  const out = document.createDocumentFragment();
  for (let i = 0; i < chars.length;) {
    let j = i;
    while (j < chars.length && on[j] === on[i]) j++;
    const s = chars.slice(i, j).join('');
    out.append(on[i] ? el('mark', 'y', s) : s);
    i = j;
  }
  return out;
}
let pal = null;
function openPalette(hint, ok, done, back, q = '', among) {
  pal = { ok, done, back, among, i: 0, hits: [] };
  const box = $('#q');
  box.placeholder = hint; box.value = q;
  hidePops();
  $('#palette').showModal();
  box.focus();
  listHits();
}
const search = q => openPalette('Rechercher dans tes notes', undefined, show, caret(), typeof q === 'string' ? q : '');
function listHits() {
  const q = $('#q').value;
  pal.hits = pal.among ? pal.among.filter(i => lower(title(i)).includes(lower(q.trim()))) : find(q, pal.ok); pal.i = 0;
  const box = $('#hits');
  if (!pal.hits.length) return box.replaceChildren(el('p', '', `Aucune note ne contient « ${q.trim()} ».`));
  box.replaceChildren(...pal.hits.map((id, i) => {
    const b = el('button', i ? '' : 'pick'), text = (id === ROOT ? '' : plain(id).replace(/\s+/g, ' ').trim()) || title(id), w = lower(q).split(/\s+/)[0], at = w ? lower(text).indexOf(w) : 0;
    const from = at > 70 ? at - 40 : 0;
    b.dataset.hit = i; b.tabIndex = -1;
    b.append(from ? '…' : '', marked(text.slice(from, from + 150), q));
    if (trail(id)) b.append(el('small', '', trail(id)));
    return b;
  }));
  box.scrollTop = 0;
}
function takeHit(i) { const id = pal.hits[i], { done } = pal; if (!id) return; pal.back = null; $('#palette').close(); done(id); }
$('#q').addEventListener('input', listHits);
$('#q').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); return takeHit(pal.i); }
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !pal.hits.length) return;
  e.preventDefault();
  pal.i = (pal.i + (e.key === 'ArrowDown' ? 1 : -1) + pal.hits.length) % pal.hits.length;
  [...$('#hits').children].forEach((b, i) => { b.classList.toggle('pick', i === pal.i); if (i === pal.i) b.scrollIntoView({ block: 'nearest' }); });
});
$('#palette').addEventListener('close', () => { if (pal.back) edit(...pal.back); });

/* ───────── Souris ───────── */
document.addEventListener('mousedown', e => {
  mouseDown = true;
  const b = e.target.closest('button, .pop');
  if (b && active && !b.closest('dialog')) e.preventDefault(); // garde le curseur dans la ligne
  if (!e.target.closest('.pop, .more') && !$('#menu').hidden) hidePops();
}, true);
document.addEventListener('mouseup', () => {
  mouseDown = false;
  setTimeout(() => {
    if (lateBlur) { lateBlur = false; if (document.activeElement !== ta) leave(); }
    updateBar();
  });
}, true);
document.addEventListener('selectionchange', () => { if (document.activeElement === ta) updateBar(); });
$('#main').addEventListener('scroll', () => { if (!$('#bar').hidden || !$('#pill').hidden) updateBar(); $('#menu').hidden = true; });

// Position brute correspondant à un point du texte affiché.
function rawAt(node, off, box, id) {
  const len = N(id).text.length, x = node.parentElement?.closest('[data-o]');
  if (node.nodeType !== 3 || !x || !box.contains(x)) return off ? len : 0;
  const all = box.querySelectorAll('[data-o]');
  if (x === all[all.length - 1] && off >= node.length) return len;
  return +x.dataset.o + (x.dataset.atom ? 0 : off);
}
const ownerOf = box => box.closest('.node')?.dataset.id || cur;
function clickText(e) {
  const g = getSelection(), boxOf = n => (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('.text');
  if (!g.isCollapsed && g.rangeCount) {
    const r = g.getRangeAt(0), a = boxOf(r.startContainer), b = boxOf(r.endContainer);
    if (a && b && !a.contains(ta) && !b.contains(ta)) {
      const ia = ownerOf(a), ib = ownerOf(b);
      if (reader) return;
      if (a === b) return ia !== ROOT && edit(ia, rawAt(r.startContainer, r.startOffset, a, ia), rawAt(r.endContainer, r.endOffset, a, ia));
      if (ia !== cur && ib !== cur) return pick(ia, ib);
    }
  }
  const box = e.target.closest('.text');
  if (!box) { if (sel && !e.target.closest('button')) { sel = null; render(); } return; }
  if (box.contains(ta)) return;
  const id = ownerOf(box);
  if (id === ROOT) return;
  const p = document.caretPositionFromPoint?.(e.clientX, e.clientY), r = !p && document.caretRangeFromPoint?.(e.clientX, e.clientY);
  const node = p ? p.offsetNode : r?.startContainer, off = p ? p.offset : r?.startOffset;
  edit(id, node && box.contains(node) ? rawAt(node, off, box, id) : Infinity);
}

const actions = {
  search: () => search(),
  side: () => document.body.classList.toggle('side-open'),
  help: () => $('#help').showModal(),
  import: importFiles, opml: exportOpml, backup,
  theme: () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; paintTheme(t); localStorage.setItem('puce.theme', t); },
  'new-doc': () => newDoc(boxOf(cur)), 'new-folder': () => newDoc(boxOf(cur), true),
  label: () => { const k = linkAt(); if (k) openLabel(active, k); },
  add: () => isBox(cur) ? newDoc(cur) : addTo(cur),
};
const keyActions = {
  out: () => active !== cur && indent([active], true), in: () => active !== cur && indent([active]),
  up: () => active !== cur && shift([active], -1), down: () => active !== cur && shift([active], 1),
  check: () => check([active]),
  mark: () => { if (ta.selectionStart === ta.selectionEnd) ta.select(); updateBar(); },
  link: () => { const { value: v, selectionStart: s, selectionEnd: e } = ta; setText(v.slice(0, s) + '[[' + v.slice(e), s + 2); suggest(); },
  pic: async () => { const id = active, f = await chooseFiles('image/*', true); if (f.length) addImages(f, id); },
  undo,
};
function newDoc(up = ROOT, folder = false) { let id; change(() => { id = fromSpec({ text: '', folder }, up); if (N(up).fold) touch(up).fold = false; }); go(id); edit(id, 0); }

let dragged = false;
document.addEventListener('click', e => {
  const t = e.target, b = t.closest('button, a, .tag, img, #veil');
  if (dragged) { dragged = false; return; }
  const d = b?.dataset || {}, id = t.closest('.node')?.dataset.id || cur;
  if (b) {
    if (d.do) return actions[d.do]();
    if (d.close != null) return b.closest('dialog').close();
    if (d.key) return active && keyActions[d.key]();
    if (d.twist) return twist(d.twist);
    if (d.day) return openMap(d.day);
    if (d.goal) return addTo(d.goal);
    if (d.span != null) return openPeriod(periods(mapOf(cur)).find(p => p.id === d.span));
    if (d.docmenu) return openMenu([d.docmenu], b.getBoundingClientRect());
    if (d.go) {
      e.preventDefault();
      if (d.go !== ROOT && N(d.go)?.folder && N(d.go).fold) twist(d.go, false);
      return go(d.go);
    }
    if (d.show) return show(d.show);
    if (d.hl != null) return highlight(d.hl);
    if (d.wrap) return wrap(d.wrap);
    if (d.comp) return accept(+d.comp);
    if (d.hit) return takeHit(+d.hit);
    if (d.tag) return search(d.tag);
    if (d.copy != null) return navigator.clipboard.writeText(d.copy).then(() => toast('Code copié'), () => toast("La copie a été refusée par le navigateur."));
    if (d.unpic) { const at = caret(); return change(() => { const n = touch(id); n.imgs = n.imgs.filter(i => i !== d.unpic); return at; }); }
    if (d.zoom) { $('#zoom img').src = b.src; return $('#zoom').showModal(); }
    if (b.matches('.fold')) return fold(id);
    if (b.matches('.dot')) return go(id);
    if (b.matches('.more')) return openMenu([id], b.getBoundingClientRect());
    if (b.matches('a[href], img') || !b.matches('a')) return;
  }
  if (t.closest('#zoom')) return $('#zoom').close();
  if (t.closest('#main')) clickText(e);
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('mousedown', e => {
  const r = d.getBoundingClientRect();
  if (e.target === d && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)) d.close();
});
$('#login').addEventListener('submit', e => { e.preventDefault(); actions.login(); });

function openMenu(ids, r) {
  if (reader) return;
  const n = N(ids[0]), menu = $('#menu'), item = (label, fn, cls) => { const b = el('button', cls, label); b.onclick = () => { menu.hidden = true; fn(); }; return b; };
  const at = ids[0];
  hidePops();
  const doc = isDoc(at), map = isMap(at);
  menu.replaceChildren(...[
    item('Ouvrir', () => go(at)),
    doc && !map && item('Renommer', () => { go(at); edit(at); }),
    n.folder && item('Nouveau document ici', () => newDoc(at)),
    n.folder && item('Nouveau dossier ici', () => newDoc(at, true)),
    !doc && item(n.done ? 'Décocher' : 'Cocher', () => check(ids)),
    ...(isFixed(at) ? [] : linksIn(n.text).slice(0, 6)).map((k, i, all) => item((k.named ? 'Modifier le libellé' : 'Ajouter un libellé') + (all.length > 1 ? ` : ${k.named ? k.label : k.url.replace(/^https?:\/\/(www\.)?/, '')}` : ''), () => openLabel(at, k))),
    !doc && item('Ajouter une image…', async () => { const f = await chooseFiles('image/*', true); if (f.length) addImages(f, at); }),
    !map && item('Déplacer vers…', () => moveTo(ids)),
    cloud && item(shares.has(at) ? 'Partage en cours…' : 'Partager…', () => openShare(at)),
    item('Supprimer', async () => {
      if (map && !await ask(`Supprimer « ${title(at)} », avec tous ses jours, objectifs et périodes ?`, 'Supprimer')) return;
      const count = i => N(i).kids.reduce((t, k) => t + (N(k).folder ? count(k) : 1), 0), many = n.folder ? count(at) : 0;
      if (many && !await ask(`Supprimer le dossier « ${title(at)} » et ${many > 1 ? 'ses ' + many + ' documents' : 'son document'} ?`, 'Supprimer')) return;
      drop(ids);
    }, 'bad'),
  ].filter(Boolean));
  menu.hidden = false;
  place(menu, { left: r.right - menu.offsetWidth, top: r.top, bottom: r.bottom });
}
document.addEventListener('contextmenu', e => {
  const id = e.target.closest('.doc')?.dataset.go || e.target.closest('.item')?.querySelector('[data-docmenu]')?.dataset.docmenu || e.target.closest('.dot')?.closest('.node').dataset.id;
  if (!id || id === ROOT) return;
  e.preventDefault();
  openMenu([id], { left: e.clientX, right: e.clientX + 210, top: e.clientY, bottom: e.clientY });
});

/* Glisser une puce par son point */
list.addEventListener('pointerdown', e => {
  const dot = e.target.closest('.dot');
  if (!dot || e.button || reader) return;
  const id = dot.closest('.node').dataset.id, ids = sel && range().includes(id) ? range() : [id], x0 = e.clientX, y0 = e.clientY, bar = $('#drop');
  let on = false, goal = null;
  const step = innerWidth <= 760 ? 19 : 26, low = isMap(cur) ? 2 : 1; // dans la War Map, le niveau 1 est le trimestre
  const move = ev => {
    if (!on) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < (isTouch() ? 9 : 5)) return;
      on = true;
      dot.setPointerCapture(e.pointerId);
      ids.forEach(i => rows.get(i)?.node.classList.add('drag'));
    }
    document.querySelectorAll('.doc.over').forEach(d => d.classList.remove('over'));
    bar.hidden = true; goal = null;
    const doc = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.doc');
    if (doc) {
      const to = doc.dataset.go;
      if (to && to !== ROOT && !isMap(to) && !N(to).folder && !ids.some(i => inside(to, i))) { doc.classList.add('over'); goal = () => [to, N(to).kids.length, true]; }
      return;
    }
    const m = $('#main');
    if (ev.clientY < 90) m.scrollTop -= 12; else if (ev.clientY > innerHeight - 50) m.scrollTop += 12;
    const all = visible().filter(v => !ids.some(i => inside(v.id, i)));
    let k = -1;
    all.forEach((v, i) => { const r = rows.get(v.id).row.getBoundingClientRect(); if (r.top + r.height / 2 < ev.clientY) k = i; });
    const above = all[k], next = all[k + 1], left = list.getBoundingClientRect().left;
    if (!above && low > 1) return;
    const shut = above && N(above.id).fold && N(above.id).kids.length;
    const d = Math.max(next ? next.d : 1, low, Math.min(above ? above.d + (shut ? 0 : 1) : 1, low + Math.round((ev.clientX - left - 15) / step)));
    const r = above ? rows.get(above.id).row.getBoundingClientRect() : list.getBoundingClientRect();
    bar.hidden = false;
    bar.style.left = left + (d - low) * step + 14 + 'px';
    bar.style.top = (above ? r.bottom : r.top) - 1.5 + 'px';
    bar.style.width = Math.max(60, (above ? r.width : list.offsetWidth) - 14) + 'px';
    goal = () => {
      if (!above) return [cur, 0];
      if (d > above.d) return [above.id, 0];
      const a = path(above.id).at(d - above.d - 1);
      return [N(a).up, index(a) + 1];
    };
  };
  const end = ev => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    bar.hidden = true;
    document.querySelectorAll('.drag, .doc.over').forEach(x => x.classList.remove('drag', 'over'));
    if (!on) return;
    dragged = true;
    setTimeout(() => { dragged = false; }, 50);
    if (ev.type !== 'pointerup' || !goal) return;
    const at = caret();
    let far;
    change(() => {
      ids.forEach(detach);
      let [to, i, away] = goal();
      far = away && to;
      ids.forEach(x => attach(x, to, i++));
      return far ? undefined : at;
    });
    if (far) { if (active && !rowOf(active)) active = null; toast(`Déplacé dans ${title(far)}`, 'Annuler', undo); }
  };
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
});

/* Ranger documents et dossiers à la souris (au doigt : menu ••• puis Déplacer vers) */
$('#docs').addEventListener('pointerdown', e => {
  const b = e.target.closest('.doc'), id = b?.dataset.go;
  if (!b || e.button || e.pointerType === 'touch' || id === ROOT) return;
  const x0 = e.clientX, y0 = e.clientY, line = $('#drop');
  let on = false, goal = null;
  const clear = () => { line.hidden = true; goal = null; document.querySelectorAll('.doc.over').forEach(d => d.classList.remove('over')); };
  const move = ev => {
    if (!on) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; on = true; }
    clear();
    const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#docs .item')?.querySelector('.doc'), to = t?.dataset.go;
    if (!to || inside(to, id)) return;
    const r = t.getBoundingClientRect(), y = (ev.clientY - r.top) / r.height;
    if (to === ROOT) { t.classList.add('over'); goal = () => [ROOT, 0]; return; }
    if (N(to).folder && y > .28 && (y < .72 || !N(to).fold)) { t.classList.add('over'); goal = () => [to, N(to).kids.length]; return; }
    const after = y > .5;
    line.hidden = false;
    line.style.left = r.left + 'px'; line.style.width = r.width + 'px'; line.style.top = (after ? r.bottom : r.top) - 1.5 + 'px';
    goal = () => [N(to).up, index(to) + (after ? 1 : 0)];
  };
  const end = ev => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    const where = goal;
    clear();
    if (!on) return;
    dragged = true;
    setTimeout(() => { dragged = false; }, 50);
    if (ev.type !== 'pointerup' || !where) return;
    const at = caret();
    change(() => { detach(id); const [up, i] = where(); attach(id, up, i); return at; });
  };
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
});

/* ───────── Messages ───────── */
let toastTimer;
function toast(text, label, fn) {
  const t = $('#toast');
  t.replaceChildren(el('span', '', text));
  if (label) { const b = el('button', '', label); b.onclick = () => { t.hidden = true; fn(); }; t.append(b); }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, label ? 7000 : 4500);
}
function ask(text, ok) {
  const d = $('#ask');
  d.querySelector('p').textContent = text;
  d.querySelector('.solid').textContent = ok;
  d.returnValue = '';
  d.showModal();
  return new Promise(done => d.addEventListener('close', () => done(d.returnValue === 'ok'), { once: true }));
}

/* ───────── Import, export ───────── */
function chooseFiles(accept, multiple) {
  const f = $('#file');
  f.accept = accept; f.multiple = multiple; f.value = '';
  return new Promise(done => { f.onchange = () => done([...f.files]); f.oncancel = () => done([]); f.click(); });
}
function download(name, type, text) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const today = () => { const d = new Date(), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

// Format de Dynalist : première ligne dans text, suite dans _note.
function toOpml() {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
  const line = (id, pad) => {
    const n = N(id), t = n.text.replace(/==\{[vrbo]\}/g, '=='), cut = openFence(t, t.indexOf('\n')) ? -1 : t.indexOf('\n');
    const open = `${pad}<outline text="${esc(cut < 0 ? t : t.slice(0, cut))}"${cut < 0 ? '' : ` _note="${esc(t.slice(cut + 1))}"`}${n.done ? ' complete="true"' : ''}${n.fold ? ' collapsed="true"' : ''}${n.folder ? ' folder="true"' : ''}`;
    return n.kids.length ? `${open}>\n${n.kids.map(k => line(k, pad + '  ')).join('\n')}\n${pad}</outline>` : open + '/>';
  };
  return `<?xml version="1.0" encoding="utf-8"?>\n<opml version="2.0">\n  <head><title>Puce</title></head>\n  <body>\n${N(ROOT).kids.map(k => line(k, '    ')).join('\n')}\n  </body>\n</opml>\n`;
}
function fromOpml(text, name) {
  const x = new DOMParser().parseFromString(text, 'text/xml'), body = x.querySelector('body');
  if (x.querySelector('parsererror') || !body) throw Error('opml');
  const read = o => {
    const note = o.getAttribute('_note'), yes = a => o.getAttribute(a) === 'true';
    return { text: (o.getAttribute('text') || '') + (note ? '\n' + note : ''), done: yes('complete') || yes('_complete'), fold: yes('collapsed'), folder: yes('folder'), kids: [...o.children].filter(c => c.tagName === 'outline').map(read) };
  };
  const kids = [...body.children].filter(c => c.tagName === 'outline').map(read), head = x.querySelector('head > title')?.textContent.trim();
  // Un export complet de Puce redevient des documents ; un fichier Dynalist devient un document.
  return head === 'Puce' ? kids : [{ text: head || name.replace(/\.\w+$/, ''), kids }];
}
function exportOpml() {
  download(`puce-${today()}.opml`, 'text/x-opml', toOpml());
  toast('OPML exporté, sans les images ni les couleurs. La sauvegarde complète garde tout.');
}
const asDataUrl = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsDataURL(b); });
async function makeBackup() {
  await flush();
  for (const i of new Set([...nodes.values()].flatMap(n => n.imgs))) await picture(i); // récupère celles restées en ligne
  const s = db.transaction('images').objectStore('images');
  const [keys, recs] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]), images = {};
  for (let i = 0; i < keys.length; i++) images[keys[i]] = await asDataUrl(recs[i].blob);
  return JSON.stringify({ app: 'puce', version: 1, date: new Date().toISOString(), nodes: [...nodes.values()], images });
}
async function backup() {
  download(`puce-${today()}.json`, 'application/json', await makeBackup());
  const lost = new Set([...nodes.values()].flatMap(n => n.imgs).filter(i => missing.has(i))).size;
  toast(lost ? `Sauvegarde créée, mais ${lost} image(s) manquent : réessaie une fois en ligne.` : 'Sauvegarde créée, images comprises.');
}
async function restore(data) {
  if (data?.app !== 'puce' || !Array.isArray(data.nodes) || !data.nodes.some(n => n.id === ROOT)) throw Error('json');
  const ids = new Set(data.nodes.map(n => n.id));
  const clean = data.nodes.map(n => blank({ ...n, text: String(n.text ?? ''), kids: (n.kids || []).filter(k => ids.has(k)), imgs: n.imgs || [], links: n.links || {} }));
  const pics = await Promise.all(Object.entries(data.images || {}).map(async ([id, u]) => [id, await (await fetch(u)).blob()]));
  const t = db.transaction(['nodes', 'images', 'sent', 'meta'], 'readwrite'), s = t.objectStore('nodes'), p = t.objectStore('images');
  s.clear(); p.clear(); t.objectStore('sent').clear();
  clean.forEach(n => s.put(n, n.id));
  pics.forEach(([id, blob]) => p.put({ blob }, id));
  t.objectStore('meta').put(uid(), 'rev'); t.objectStore('meta').put(2, 'format');
  await finished(t);
  urls.forEach(u => URL.revokeObjectURL(u)); urls.clear();
  await load();
  past = []; future = [];
  go(ROOT);
  later();
}
async function importFiles() {
  for (const f of await chooseFiles('.opml,.xml,.json,.txt,.md', true)) {
    try {
      const text = await f.text();
      if (/\.json$/i.test(f.name)) {
        const data = JSON.parse(text);
        if (!await ask('Restaurer cette sauvegarde remplace toutes les notes actuelles' + (localStorage.getItem('puce.account') ? ', sur tous tes appareils' : '') + '. Cette action est définitive.', 'Remplacer mes notes')) continue;
        await flush();
        await restore(data);
        toast('Sauvegarde restaurée.');
      } else {
        const docs = /\.(opml|xml)$/i.test(f.name) ? fromOpml(text, f.name) : [{ text: f.name.replace(/\.\w+$/, ''), kids: parseOutline(text) }];
        let first;
        active = null;
        change(() => { for (const d of docs) { const id = fromSpec(d, ROOT); first ??= id; } });
        if (first) go(first);
        toast(docs.length > 1 ? `${docs.length} documents importés` : 'Document importé', 'Annuler', undo);
      }
    } catch (e) { console.error(e); toast(`« ${f.name} » n'a pas pu être lu. Formats acceptés : OPML, texte, ou une sauvegarde Puce.`); }
  }
}

/* ───────── Démarrage ───────── */
const FIRST = [
  { text: '👋 Découvrir Puce', kids: [
    { text: 'Clique sur cette ligne et écris. **Entrée** crée une puce, **Tab** la décale.' },
    { text: 'Sélectionne des mots pour les ==surligner==, en =={v}vert==, en =={r}rose==, en =={b}bleu== ou en =={o}orange==.' },
    { text: 'Tape `[[` pour lier une autre note, comme [[📥 Inbox]].' },
    { text: 'Colle une image avec Ctrl V, ou dépose un fichier sur une ligne.' },
    { text: 'Le point à gauche fait deux choses', kids: [
      { text: 'Clique dessus pour entrer dans la puce.' },
      { text: 'Glisse-le pour la déplacer, même vers un document du panneau.' },
    ] },
    { text: 'Tes scripts restent bien alignés dans un bloc de code :\n```powershell\nGet-ChildItem *.txt |\n  Sort-Object Length\n```' },
    { text: 'Une puce repliée garde son contenu à portée de clic', fold: true, kids: [{ text: 'Ctrl . replie et déplie sans la souris.' }] },
  ] },
  { text: '📥 Inbox', kids: [{ text: '' }] },
  { text: '💡 Idées et réflexions', kids: [{ text: '' }] },
  { text: '📝 Scripts', kids: [{ text: '' }] },
  { text: '📁 Projets', kids: [{ text: '' }] },
];
const spot = () => { const m = /^#s=(\w+)\/?(.*)$/.exec(location.hash); return m ? { token: m[1], id: m[2] } : { id: location.hash.slice(1) }; };
addEventListener('hashchange', () => {
  const { token, id } = spot();
  if (token !== reader?.token) return location.reload();
  if (id !== cur && N(id)) go(id);
});
addEventListener('focus', () => { if (db) refresh(); });
addEventListener('blur', () => { if (db) flush(); });
for (const quit of ['beforeunload', 'pagehide']) addEventListener(quit, () => { if (db) flush(); });
document.addEventListener('visibilitychange', () => { if (db && document.hidden) flush(); });

function paintTheme(t) {
  document.documentElement.dataset.theme = t;
  $('meta[name=theme-color]').content = t === 'dark' ? '#1b1933' : '#ffffff';
}
// Une page restée en mémoire peut recevoir des scripts plus récents qu'elle : on repart d'une page neuve.
async function renew() {
  if (Date.now() - sessionStorage.getItem('puce.renew') < 20000) return false;
  sessionStorage.setItem('puce.renew', Date.now());
  try { if (!(await fetch('./?' + BUILD, { cache: 'reload' })).ok) return false; } catch { return false; }
  for (const k of await caches?.keys() || []) await caches.delete(k);
  location.reload();
  return true;
}
function broken(e) { // mieux vaut un message clair qu'une page vide où l'on écrirait
  console.error(e);
  const b = el('button', 'solid', 'Recharger');
  b.onclick = () => location.reload();
  document.body.replaceChildren(el('p', 'broken', 'Puce n\'a pas pu s\'ouvrir correctement. Tes notes sont en sécurité : recharge la page une fois en ligne.'), b);
}
async function start() {
  if (PAGE !== BUILD) { if (!await renew()) throw Error(`page ${PAGE}, scripts ${BUILD}`); return; }
  paintTheme(localStorage.getItem('puce.theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  fitScreen();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(console.warn);
  const at = spot();
  if (at.token) return openReader(at.token, at.id);
  try { db = await openDb(); await load(); }
  catch (e) { console.error(e); $('#page').replaceChildren(el('p', '', 'Ce navigateur bloque le stockage local : Puce ne peut pas enregistrer tes notes ici. Ouvre la page hors navigation privée, dans Chrome, Edge, Safari ou Firefox.')); return; }
  if (!owner && !base.size) {
    // Identifiants fixes : deux appareils neufs reconnaissent le même contenu de départ au lieu de le doubler.
    const seeds = new Map([[ROOT, blank({ id: ROOT, at: 0 })]]);
    const plant = (spec, up) => { const id = 'debut-' + seeds.size, n = blank({ id, up, text: spec.text, fold: !!spec.fold, at: 0 }); seeds.set(id, n); n.kids = (spec.kids || []).map(k => plant(k, id)); return id; };
    seeds.get(ROOT).kids = FIRST.map(s => plant(s, ROOT));
    seeds.forEach((n, id) => { base.set(id, { rev: 0, n: copy(n) }); dirtyBase.add(id); });
    if (!N(ROOT)) { seeds.forEach((n, id) => nodes.set(id, n)); save(nodes.keys()); }
    audit();
    await flush();
  }
  navigator.storage?.persist?.();
  await sweepImages();
  go([at.id, localStorage.getItem('puce.last')].find(id => N(id)) || N(ROOT).kids[0] || ROOT);
  startSync();
}
