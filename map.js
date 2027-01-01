'use strict';
/* ───────── War Map ─────────
   Rien de spécial dans les données : ce sont des puces ordinaires aux identifiants fixes, pour que
   deux appareils parlent toujours du même jour.
   map-2027 › map-2027-q1…q4 (objectifs), map-2027-01…12 (objectifs), map-2027-p (périodes), map-2027-j › map-2027-01-05 (jours) */
const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const two = x => String(x).padStart(2, '0');
const isMap = id => /^map-\d{4}$/.test(id);
const isQuarter = id => /^map-\d{4}-q\d$/.test(id);
const isMonth = id => /^map-\d{4}-\d\d$/.test(id);
const isDay = id => /^map-\d{4}-\d\d-\d\d$/.test(id);
const isStore = id => /^map-\d{4}-[jp]$/.test(id);   // rangements jamais montrés
const isFixed = id => /^map-\d{4}(-|$)/.test(id);     // titre et place fixes
const mapOf = id => id.slice(0, 8);
const thisDay = () => 'map-' + today();
const dayId = d => `map-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const dateOf = id => { const [, y, m, d = 1] = id.split('-').map(Number); return new Date(y, m - 1, d); };
const weekday = d => (d.getDay() + 6) % 7; // lundi = 0
const lengthOf = (y, m) => new Date(y, m, 0).getDate();
const dayName = id => { const d = dateOf(id), n = d.getDate(); return `${DAYS[weekday(d)]} ${n === 1 ? '1er' : n} ${MONTHS[d.getMonth()].toLowerCase()} ${d.getFullYear()}`; };
const quarters = id => N(id).kids.filter(isQuarter).sort();

function plant(id, up, text) {
  if (N(id)) return;
  nodes.set(id, blank({ id, up, text, at: 0 }));
  N(up).kids.push(id);
  titles = null;
  save([id, up]);
}
function plantMap(y) {
  const m = 'map-' + y;
  if (!N(m)) { past = []; future = []; } // l'historique ne connaît pas cette nouvelle branche
  plant(m, ROOT, `War Map ${y}`);
  for (let q = 1; q <= 4; q++) plant(`${m}-q${q}`, m, `${q === 1 ? '1er' : q + 'e'} trimestre ${y}`);
  MONTHS.forEach((name, i) => plant(`${m}-${two(i + 1)}`, m, `${name} ${y}`));
  plant(m + '-p', m, 'Périodes');
  plant(m + '-j', m, 'Jours');
  return m;
}
function openMap(id) { // année, mois ou jour, créé au besoin
  if (!reader) {
    plantMap(id.slice(4, 8));
    if (isDay(id)) plant(id, mapOf(id) + '-j', dayName(id));
  }
  if (!N(id)) return;
  go(id);
  if (isDay(id) && !reader && !N(id).kids.some(filled)) addTo(id);
}
const filled = id => { const n = N(id); return !!n && (!!n.text.trim() || n.imgs.length > 0 || n.kids.some(filled)); };
function addTo(up) {
  change(() => { const k = N(up).kids.at(-1); return [k && !filled(k) && !N(k).kids.length ? k : create0(up)]; });
}
// Chemin affiché : un jour se range sous son mois.
function way(id) {
  const p = path(id), day = p.find(isDay);
  return p.flatMap(i => !isStore(i) ? [i] : day && N(day.slice(0, 11)) ? [day.slice(0, 11)] : []);
}

/* Périodes : une puce lisible, « ==Mémoire== 02/01 au 09/01 » */
const SPAN = /^==(?:\{([vrbo])\})?(.+?)== (\d\d)\/(\d\d) au (\d\d)\/(\d\d)$/;
function periods(map) {
  return (N(map + '-p')?.kids || []).flatMap(id => {
    const m = SPAN.exec(N(id).text);
    return m ? [{ id, col: m[1] || 'y', name: m[2], from: `${map}-${m[4]}-${m[3]}`, to: `${map}-${m[6]}-${m[5]}` }] : [];
  }).sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : a.id < b.id ? -1 : 1);
}
const during = (list, id) => list.filter(p => p.from <= id && id <= p.to);
const brief = id => { const d = dateOf(id); return `${d.getDate() === 1 ? '1er' : d.getDate()} ${MONTHS[d.getMonth()].toLowerCase()}`; };
const spanText = p => p.from === p.to ? brief(p.from) : `${brief(p.from)} au ${brief(p.to)}`;
let period = null;
function openPeriod(p) {
  if (reader) return;
  const y = cur.slice(4, 8), f = $('#period'), t = thisDay(), first = mapOf(t) === mapOf(cur) ? t : `map-${y}-01-01`;
  period = { id: p?.id, map: mapOf(cur) };
  f.querySelector('h2').textContent = p ? 'Modifier la période' : 'Nouvelle période';
  f.querySelector('.bad').hidden = !p;
  $('#p-name').value = p?.name || '';
  for (const [s, v] of [['#p-from', p?.from || first], ['#p-to', p?.to || p?.from || first]]) { $(s).min = y + '-01-01'; $(s).max = y + '-12-31'; $(s).value = v.slice(4); }
  f.querySelector(`[name=p-col][value="${p?.col || 'y'}"]`).checked = true;
  f.showModal();
  $('#p-name').focus();
}
$('#period form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#p-name').value.replace(/={2,}/g, '').replace(/^\{[vrbo]\}/, '').trim(), col = $('[name=p-col]:checked').value;
  if (!name) return $('#p-name').focus();
  const [a, b] = [$('#p-from').value, $('#p-to').value].sort(), fr = d => d.slice(8) + '/' + d.slice(5, 7);
  const text = `==${col === 'y' ? '' : `{${col}}`}${name}== ${fr(a)} au ${fr(b)}`, { id, map } = period;
  $('#period').close();
  change(() => { if (N(id)) touch(id).text = text; else fromSpec({ text }, map + '-p'); });
});

/* Affichage, appelé à chaque dessin de la page */
function drawMap() {
  const now = thisDay(), y = now.slice(4, 8), nav = $('#plan'), here = way(cur);
  const entry = (label, id, on, svg) => { const row = el('div', 'item' + (on ? ' on' : '')), b = el('button', 'doc', label); b.dataset.day = id; if (on) b.setAttribute('aria-current', 'page'); b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`); row.append(b); return row; };
  const onDay = here.includes(now), map = here.find(isMap), year = entry(`War Map ${y}`, 'map-' + y, map && !onDay, '<path d="M4 5h16v15H4zM4 10h16M10 10v10M15 10v10"/>');
  if (N('map-' + y)) { const m = el('button', 'more', '•••'); m.dataset.docmenu = 'map-' + y; m.setAttribute('aria-label', 'Actions sur la War Map'); year.append(m); }
  nav.replaceChildren(entry("Aujourd'hui", now, onDay, '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'), year);

  const kind = isMap(cur) ? 'year' : isMonth(cur) ? 'month' : isDay(cur) ? 'day' : '', tools = $('#tools'), cal = $('#cal');
  $('#page').dataset.view = kind;
  tools.hidden = !kind;
  cal.hidden = !(kind === 'year' || (kind === 'month' && N(mapOf(cur))));
  $('#goals').hidden = kind !== 'month';
  $('#add').hidden = kind === 'year';
  if (kind) $('#add').textContent = kind === 'month' ? '+ Ajouter un objectif' : '+ Ajouter une puce';
  if (!kind) { cal.replaceChildren(); return tools.replaceChildren(); }

  const list = periods(mapOf(cur));
  const jump = (id, label, cls) => { const b = el('button', cls || 'jump', label); b.dataset.day = id; return b; };
  const Y = +cur.slice(4, 8), M = +cur.slice(9, 11), D = +cur.slice(12, 14);
  const near = step => {
    if (kind === 'year') return [`map-${Y + step}`, String(Y + step)];
    const d = kind === 'month' ? new Date(Y, M - 1 + step, 1) : new Date(Y, M - 1, D + step), id = dayId(d);
    return kind === 'month' ? [id.slice(0, 11), MONTHS[d.getMonth()]] : [id, `${DAYS[weekday(d)].slice(0, 3)}. ${d.getDate()}`];
  };
  // On ne propose pas une année passée qui n'a jamais servi.
  const ok = id => reader ? N(id) : N(mapOf(id)) || id.slice(4, 8) >= y;
  const [a, b] = [near(-1), near(1)];
  tools.replaceChildren(...[ok(a[0]) && jump(a[0], '‹ ' + a[1]), !reader && cur !== now && jump(now, "Aujourd'hui"), ok(b[0]) && jump(b[0], b[1] + ' ›'),
    ...(kind === 'day' ? during(list, cur).map(p => el('mark', p.col, p.name)) : [])].filter(Boolean));
  if (kind === 'year') drawYear(list, now); else if (kind === 'month') drawMonth(list, now, Y, M);
}
function drawYear(list, now) {
  quarters(cur).forEach((q, i) => {
    const node = rows.get(q).node;
    let side = node.querySelector(':scope > .minis'), add = node.querySelector(':scope > .goal');
    if (!side) {
      side = el('div', 'minis'); node.append(side);
      if (!reader) { add = el('button', 'goal', '+ Ajouter un objectif'); add.dataset.goal = q; node.append(add); }
    }
    side.replaceChildren(...[1, 2, 3].map(k => mini(`${cur}-${two(i * 3 + k)}`, list, now)));
  });
  const head = el('h2', '', 'Périodes'), box = el('div', 'spans');
  box.append(...list.map(p => { const b = el(reader ? 'span' : 'button', 'span'); b.dataset.span = p.id; b.append(el('mark', p.col, p.name), ' ' + spanText(p)); return b; }));
  if (!list.length) box.append(el('p', '', reader ? 'Aucune période.' : 'Donne une couleur aux semaines qui comptent : un projet, des vacances, un lancement.'));
  if (!reader) { const b = el('button', 'goal', '+ Ajouter une période'); b.dataset.span = ''; box.append(b); }
  $('#cal').replaceChildren(head, box);
}
function mini(month, list, now) {
  const b = el('button', 'mini'), d = dateOf(month), y = d.getFullYear(), m = d.getMonth() + 1, grid = el('span', 'grid');
  b.dataset.day = month;
  b.setAttribute('aria-label', `Ouvrir ${MONTHS[m - 1].toLowerCase()} ${y}`);
  for (let i = 1; i <= lengthOf(y, m); i++) {
    const id = `${month}-${two(i)}`, x = el('span', '', i), on = during(list, id).slice(0, 3);
    if (i === 1) x.style.gridColumnStart = weekday(d) + 1;
    if (on.length) { x.className = 'on'; x.style.background = on.length === 1 ? `var(--${on[0].col})` : `linear-gradient(${on.map((p, k) => `var(--${p.col}) ${k * 100 / on.length}% ${(k + 1) * 100 / on.length}%`).join()})`; }
    if (N(id)?.kids.some(filled)) x.classList.add('has');
    if (id === now) x.classList.add('now');
    grid.append(x);
  }
  b.append(el('b', '', MONTHS[m - 1]), grid);
  return b;
}
function drawMonth(list, now, y, m) {
  const head = el('div', 'week'), grid = el('div', 'month'), lead = weekday(dateOf(cur)), count = lengthOf(y, m);
  head.append(...DAYS.map(d => el('span', '', d.slice(0, 3))));
  for (let i = 0; i < lead; i++) grid.append(el('span', 'void'));
  for (let i = 1; i <= count; i++) {
    const id = `${cur}-${two(i)}`, w = weekday(dateOf(id)), cell = el(reader && !N(id) ? 'div' : 'button', 'cell' + (id === now ? ' now' : '') + (w > 4 ? ' rest' : ''));
    if (cell.tagName === 'BUTTON') { cell.dataset.day = id; cell.setAttribute('aria-label', 'Ouvrir ' + dayName(id).toLowerCase()); }
    const num = el('span', 'num'); num.append(el('i', '', DAYS[w].slice(0, 3)), el('b', '', i));
    // Chaque période garde la même hauteur toute la semaine, pour former une bande continue.
    const a = Math.max(1, i - w), z = Math.min(count, i - w + 6), week = list.filter(p => p.from <= `${cur}-${two(z)}` && p.to >= `${cur}-${two(a)}`);
    const bands = el('span', 'bands');
    bands.append(...week.map(p => {
      const on = p.from <= id && id <= p.to, x = el('span', on ? 'band ' + p.col : 'band none', on && (p.from === id || i === a) ? p.name : '');
      if (on) { x.title = p.name; x.dataset.name = p.name; if (p.from === id) x.classList.add('first'); if (p.to === id) x.classList.add('last'); }
      return x;
    }));
    const items = (N(id)?.kids || []).filter(filled), notes = el('span', 'notes');
    notes.append(...items.slice(0, 4).map(k => el('span', N(k).done ? 'line off' : 'line', title(k))));
    if (items.length > 4) notes.append(el('span', 'rest-of', `et ${items.length - 4} de plus`));
    cell.append(num, bands, notes);
    grid.append(cell);
  }
  $('#cal').replaceChildren(head, grid);
}
Object.assign(actions, {
  'period-off': () => { const { id } = period; $('#period').close(); change(() => remove(id)); toast('Période supprimée', 'Annuler', undo); },
});
