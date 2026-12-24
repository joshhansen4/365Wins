'use strict';
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const root = document.documentElement, body = document.body, set = (k, v) => root.style.setProperty(k, v);
const book = $('.book'), strip = $('.pages'), marks = $('.marks'), card = $('.custom'), pass = $('.pass');
const still = matchMedia('(prefers-reduced-motion: reduce)');

const PHOTO = /^[a-z0-9]{20}$/;
const LIMIT = 250;       // pages in one journal
const PW = 560, PH = 780, SIDE = 59;   // one page, always this size; the whole book is scaled to fit the window
const COVERS = { Sage: '#4f6457', Clay: '#a2604d', 'Dusk blue': '#4d6480', Charcoal: '#3a3d40', Ochre: '#a87d36', Mauve: '#775c70' };
const FONTS = { Clean: 'Figtree', Book: 'Source Serif', Typewriter: 'Courier Prime', Script: 'Caveat', Print: 'Shantell' };
const SCALE = { Caveat: 1.22, 'Courier Prime': .92, Figtree: .92, 'Source Serif': .92, Shantell: .88 };
const TAB_COLORS = ['#a23e48', '#2f6690', '#4d7345', '#8a5a9e', '#a8631f', '#2b7a78', '#74583f', '#5a6478'];
const FIRST_TAGS = ['Love', 'Spirit', 'Gratitude', 'Transformative'];
const PROMPTS = ['What are you grateful for today?', 'What happened today that you want to remember?', 'Who made today better?', 'What did today teach you?', 'What small thing went right?', 'What has been on your mind?', 'Where did you notice something good?'];

/* ---------- storage: files in the desktop app, this browser's own storage when run on its own ---------- */
const KEY = '365wins';
const disk = window.desk || {
  load: () => localStorage.getItem(KEY),
  save: s => localStorage.setItem(KEY, s),
  backup: async (text, name) => {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
    return true;
  },
  photos: {
    list: async () => Object.keys(localStorage).filter(k => k.startsWith('photo-')).map(k => k.slice(6)),
    read: async id => { const s = localStorage.getItem('photo-' + id); return s && bytes(s); },
    write: async (id, b) => localStorage.setItem('photo-' + id, b64(b)),
    keep: async ids => { for (const id of await disk.photos.list()) if (!ids.includes(id)) localStorage.removeItem('photo-' + id); },
  },
};
/* settings repeats the current journal's look: it is all that shows while the file is locked, and earlier versions read it. */
let data = { settings: null, journals: [], entries: {}, backup: null };
let sealed = null;   // the encrypted file, until the passphrase opens it
let lock = null;     // { key, salt, rounds } while a locked journal is open

try {
  const raw = JSON.parse(disk.load() || 'null');

  if (raw?.sealed) { sealed = raw; data = tidy({ settings: raw.look }); } else data = tidy(raw);
} catch (e) { console.error(e); data = tidy(null); }

/* Saves run one at a time, so an older copy can never land on top of a newer one. */
let timer, dirty = false, saving = Promise.resolve(true);
const save = () => { dirty = true; clearTimeout(timer); timer = setTimeout(flush, 400); };
function flush() {
  clearTimeout(timer);
  return saving = saving.then(async () => {
    if (!dirty || sealed) return true;
    dirty = false;
    try { await disk.save(await packed()); return true; }
    catch (e) { console.error(e); dirty = true; tellNote('Your journal could not be saved. Check that the disk is not full.'); return false; }
  });
}
addEventListener('pagehide', flush);
window.desk?.onClosing(flush);

/* ---------- the lock: PBKDF2 turns the passphrase into an AES-256-GCM key ---------- */
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyFrom(pass, salt, rounds) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return { salt, rounds, key: await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) };
}
const newLock = pass => keyFrom(pass, b64(crypto.getRandomValues(new Uint8Array(16))), 600000);
async function seal(text, l) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, l.key, new TextEncoder().encode(text)));
  return JSON.stringify({ sealed: 1, look: data.settings, salt: l.salt, rounds: l.rounds, iv: b64(iv), body: b64(body) });
}
async function unseal(file, l) {
  const raw = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(file.iv) }, l.key, bytes(file.body))));
  return raw.photos ? { ...tidy(raw), photos: raw.photos } : tidy(raw);   // only backups carry photos
}
async function packed(extra, indent) {
  const { cover, font, size } = data.journals[bookOf(today())]; data.settings = { cover, font, size };
  const all = { ...data, ...extra };
  return lock ? seal(JSON.stringify(all), lock) : JSON.stringify(all, null, indent);
}

/* Only text, line breaks, bold, underline and the journal's own photos ever reach the page. */
function clean(html) {
  const out = document.createElement('div');
  (function walk(from, to) {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) to.append(n.data);
      else if (n.nodeType === 1 && /^(B|STRONG|U|BR|DIV|P)$/.test(n.tagName)) { const c = document.createElement(n.tagName); to.append(c); walk(n, c); }
      else if (n.tagName === 'IMG') { if (PHOTO.test(n.dataset.photo)) to.append(picture(n.dataset.photo, n.dataset.ratio)); }
      else if (n.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(n.tagName)) walk(n, to);
    }
  })(new DOMParser().parseFromString(String(html), 'text/html').body, out);
  return out.innerHTML;
}
function picture(id, ratio) { const i = el('img', { alt: 'Photo' }); i.dataset.photo = id; i.dataset.ratio = ratioOf(ratio); return i; }
function ratioOf(r) { return Math.min(3, Math.max(.4, Math.round(r * 1000) / 1000 || 1)); }
function tidy(d) {
  const entries = {}, date = /^\d{4}-\d\d-\d\d$/, looks = s => ({
    cover: /^#[0-9a-f]{6}$/i.test(s?.cover) ? s.cover : COVERS.Sage,
    font: Object.values(FONTS).includes(s?.font) ? s.font : 'Figtree', size: Math.min(29, Math.max(17, +s?.size || 21)) });
  for (const [k, e] of Object.entries(d?.entries || {}))
    if (date.test(k) && e) entries[k] = { title: titleOf(e.title), html: clean(e.html || ''), tags: [...new Set((Array.isArray(e.tags) ? e.tags : []).map(t => String(t).slice(0, 24)))] };
  const journals = (Array.isArray(d?.journals) ? d.journals : []).filter(Boolean).map(j => ({
    id: PHOTO.test(j.id) ? j.id : newId(), name: String(j.name || '').slice(0, 40), began: date.test(j.began) ? j.began : '', ...looks(j),
    photo: PHOTO.test(j.photo) ? j.photo : null, bleed: !!j.bleed })).sort((a, b) => a.began < b.began ? -1 : 1);
  if (!journals.length) journals.push({ id: newId(), name: '', began: '', ...looks(d?.settings), photo: null, bleed: false });
  journals[0].began = '';   // the first journal takes every day before the second one begins
  return { settings: looks(d?.settings), journals, entries, backup: date.test(d?.backup) ? d.backup : null };
}
function titleOf(t) { return String(t || '').replace(/\s+/g, ' ').trim().slice(0, 60); }
function newId() { return Array.from(crypto.getRandomValues(new Uint8Array(20)), b => 'abcdefghijklmnopqrstuvwxyz012345'[b & 31]).join(''); }

/* ---------- dates ---------- */
const keyOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = k => new Date(k + 'T12:00');
const today = () => keyOf(new Date());
const say = (k, o) => dateOf(k).toLocaleDateString('en-US', o);
const textOf = html => { const d = document.createElement('div'); d.innerHTML = html.replace(/<(div|p|br)/g, ' <$1'); return d.textContent.replace(/\s+/g, ' ').trim(); };

/* ---------- the shape of the journal ---------- */
const TITLE = 'title', END = 'end', PHOTOS = Symbol('photos');
let now = today(), pages = 2, zoom = 1, turning = null;
let LH = 32, LINES = 17;   // set by the text size
/* tag: null = the pages, '' = contents, PHOTOS, or a tag's name. off = which page of that day; p = which page of a list. */
let at = { j: bookOf(now), tag: null, day: now, off: 0, p: 0 };
const cur = () => data.journals[at.j];
function bookOf(day) { let j = 0; data.journals.forEach((b, i) => { if (b.began <= day) j = i; }); return j; }
const daysIn = j => Object.keys(data.entries).filter(k => bookOf(k) === j).sort();
const allTags = () => { const seen = []; for (const k of Object.keys(data.entries).sort()) for (const t of data.entries[k].tags) if (!seen.includes(t)) seen.push(t); return seen; };
const colorOf = t => TAB_COLORS[Math.max(0, allTags().indexOf(t)) % TAB_COLORS.length];
const hasPhoto = html => /<img/.test(html);

/* How many pages a day takes is measured once with a hidden copy, then again only when that day changes. */
const CW = PW - 2 * SIDE, counts = new Map(), visited = new Set();
const ruler = el('div', { className: 'writing ruler', inert: true });
book.append(ruler);
const columns = w => Math.max(1, Math.round((w.scrollWidth + 2 * SIDE) / PW));
function count(day) {
  if (!counts.has(day)) {
    if (!data.entries[day]) return 1;
    ruler.innerHTML = data.entries[day].html; dress(ruler, false);
    counts.set(day, columns(ruler)); ruler.replaceChildren();
  }
  return counts.get(day);
}
/* Every day starts on the next free page. Past the last page there is only a note about the next journal. */
let plan = [];
function lay() {
  const mine = at.j === bookOf(now), days = new Set(daysIn(at.j));
  for (const d of visited) if (bookOf(d) === at.j) days.add(d);
  if (mine) days.add(now);
  if (!days.size) days.add(cur().began || now);
  let p = 1;
  plan = [...days].sort().map(day => { const n = count(day), i = { day, start: p, n }; p += n; return i; });
  const t = plan.at(-1);
  if (mine && t.day === now && t.start > LIMIT && !data.entries[now]) t.day = END;
}
const item = () => plan.find(i => i.day === at.day) || plan.at(-1);
const lastPage = () => { const i = plan.at(-1); return i.day === END ? i.start - 1 : i.start + i.n - 1; };
function left() {
  if (at.tag !== null) return at.p - at.p % pages;
  const i = item(); at.day = i.day; at.off = Math.min(Math.max(0, at.off), i.n - 1);
  const p = i.start + at.off;
  return pages === 2 ? p - p % 2 : p;
}

/* ---------- drawing the open pages ---------- */
const views = new Map();   // the days on the open pages
let listing = null;
const pen = () => views.get(at.day)?.writing;
function draw() {
  marks.hidden = true;
  views.clear(); listing = null; strip.replaceChildren();
  place(); drawTabs(); nudge();
}
function place() {
  lay();
  const l = left(), r = l + pages - 1, entry = at.tag === null, folio = [...document.querySelectorAll('.spread > .folio')], paper = [...document.querySelectorAll('.spread > .paper')];
  if (entry) {
    const seen = plan.filter(i => i.start <= r && i.start + i.n > l);
    if (l === 0) seen.unshift({ day: TITLE, start: 0, n: 1 });
    for (const [day, v] of views) if (!seen.some(i => i.day === day)) { v.el.remove(); views.delete(day); }
    for (const i of seen) {
      let v = views.get(i.day);
      if (!v) { views.set(i.day, v = i.day === TITLE ? titlePage() : i.day === END ? endNote() : view(i.day)); strip.append(v.el); }
      if (v.title) fitTitle(v.title);
      v.el.style.left = (i.start - l) * PW + 'px';
      if (v.foot) v.foot.style.left = (Math.min(r, i.start + i.n - 1) - i.start) * PW + SIDE + 'px';
    }
  } else {
    if (!listing) strip.append(listing = listPage());
    listing.style.left = -l * PW + 'px';
    fetchSeen();
  }
  for (const side of [0, 1]) {
    const p = pages === 2 ? l + side : l, i = entry && plan.find(x => p >= x.start && p < x.start + x.n && x.day !== END);
    folio[side].replaceChildren(...i ? [el('b', { textContent: p > LIMIT - 10 && p <= LIMIT ? `${p} of ${LIMIT}` : p }), ...p > i.start ? [el('span', { textContent: data.entries[i.day]?.title || say(i.day, { weekday: 'long', month: 'long', day: 'numeric' }) })] : []] : []);
    paper[side].classList.toggle('plain', entry ? !i : at.tag === '' && p === 0 || at.tag === PHOTOS);
  }
  const last = plan.at(-1);
  $('.prev').disabled = entry ? l <= 1 : l === 0;
  $('.next').disabled = entry ? r >= last.start + last.n - 1 : r >= columns(listing.querySelector('.list')) - 1;
  $('.ribbon').disabled = entry && (at.day === now || at.day === END);
}

function view(day) {
  const writing = el('div', { className: 'writing', contentEditable: 'true', role: 'textbox', ariaMultiLine: 'true', ariaLabel: `Entry for ${say(day, { month: 'long', day: 'numeric', year: 'numeric' })}` });
  writing.dataset.day = day;
  writing.innerHTML = data.entries[day]?.html || ''; dress(writing);
  const pick = el('input', { type: 'date', className: 'pick', tabIndex: -1, ariaLabel: 'Go to a date' });
  const title = el('input', { type: 'text', className: 'headline', maxLength: 60, placeholder: '_______', ariaLabel: 'Title', title: 'Title this entry', autocomplete: 'off', value: data.entries[day]?.title || '' });
  title.addEventListener('focus', () => { at.day = day; });
  title.addEventListener('input', () => { const e = data.entries[day]; keep(day, e?.html || '', e?.tags || [], titleOf(title.value)); fitTitle(title); place(); });
  title.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); at.day = day; at.off = 0; place(); writing.focus({ preventScroll: true }); if (e.key === 'Enter' && item().n === 1) focusEnd(); } });
  const date = el('button', { type: 'button', className: 'day', title: 'Go to a date', textContent: say(day, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' }), onclick: () => { pick.max = now; pick.value = day; pick.showPicker(); } });
  pick.onchange = () => { if (pick.value && pick.value <= now) go({ day: pick.value }); };
  const mine = el('span', { className: 'mine' }), box = el('input', { type: 'text', className: 'tag', maxLength: 24, placeholder: 'Add a tag', ariaLabel: 'Add a tag', autocomplete: 'off', spellcheck: false }), hints = el('span', { className: 'hints' });
  const tags = el('div', { className: 'tags' }, mine, el('span', { className: 'adder' }, box, hints));
  if (disk.photos) tags.append(el('button', { type: 'button', className: 'add', textContent: 'Add photos', onmousedown: e => e.preventDefault(), onclick: () => addPhotos(v) }));
  const foot = el('footer', { className: 'foot' }, tags);
  const v = { day, title, writing, foot, mine, box, hints, el: el('section', { className: 'entry' }, el('header', { className: 'heading' }, el('h1', {}, title), el('p', { className: 'date' }, date), pick), writing, foot) };
  if (day === now) foot.append(pastNote(v));
  if (hasPhoto(writing.innerHTML)) writing.addEventListener('dragstart', e => e.preventDefault());
  writing.addEventListener('focus', () => { at.day = day; });
  writing.addEventListener('input', () => changed(v));
  writing.addEventListener('paste', e => {
    e.preventDefault();
    const images = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
    if (images.length && disk.photos) return void insert(v, images);
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });
  writing.addEventListener('drop', e => e.preventDefault());
  writing.addEventListener('beforeinput', e => { if (/^format(?!Bold|Underline)/.test(e.inputType)) e.preventDefault(); });
  writing.addEventListener('click', e => { if (e.target.dataset.photo) enlarge(v, e.target); });
  tagging(v); drawTags(v); empty(v);
  return v;
}
/* A long title gets smaller instead of running off the page. */
function fitTitle(t) { t.style.fontSize = ''; const k = t.clientWidth / t.scrollWidth; if (k < 1) t.style.fontSize = Math.max(.5, k * .98) + 'em'; }
let asked = 0;
const promptFor = day => PROMPTS[(Math.round(dateOf(day) / 864e5) + asked) % PROMPTS.length];
function empty(v) {
  const w = v.writing, blank = !w.textContent && !hasPhoto(w.innerHTML) && w.querySelectorAll('div,br,p').length < 2;
  w.toggleAttribute('data-empty', blank); w.dataset.prompt = promptFor(v.day);
  if (v.ask) v.ask.hidden = !blank;
}
/* Today's page points back to one earlier day: the same date in a past year, or else a month or a week ago. */
function pastNote(v) {
  const has = d => { const e = data.entries[keyOf(d)]; return e && textOf(e.html) ? keyOf(d) : null; };
  const back = (y, m, d) => { const x = dateOf(now), day = x.getDate(); x.setFullYear(x.getFullYear() - y, x.getMonth() - m, day - d); return !d && x.getDate() !== day ? null : has(x); };
  let day = null, label = '';
  for (let y = 1; y <= 60 && !day; y++) if (day = back(y, 0, 0)) label = y === 1 ? 'A year ago today' : `${y} years ago today`;
  if (!day && (day = back(0, 1, 0))) label = 'A month ago';
  if (!day && (day = back(0, 0, 7))) label = 'A week ago';
  v.ask = el('button', { type: 'button', className: 'ask', textContent: 'Another question', onclick: () => { asked++; empty(v); focusEnd(); } });
  return el('div', { className: 'past' }, ...day ? [el('button', { type: 'button', className: 'ago', textContent: `${label}: ${data.entries[day].title || textOf(data.entries[day].html).slice(0, 120)}`, onclick: () => go({ day }) })] : [], v.ask);
}
function titlePage() {
  const j = cur(), days = daysIn(at.j);
  return { el: el('section', { className: 'entry titlepage' }, el('h1', { textContent: j.name || '365Wins' }), el('p', { textContent: `Begun ${say(days[0] || j.began || now, { month: 'long', day: 'numeric', year: 'numeric' })}` })) };
}
function endNote() {
  const box = el('input', { type: 'text', maxLength: 40, placeholder: 'Name the next journal', ariaLabel: 'Name the next journal', autocomplete: 'off', spellcheck: false });
  const f = el('form', { onsubmit: e => { e.preventDefault(); nextJournal(box.value); } }, box, el('button', { className: 'done', textContent: 'Start it' }));
  return { el: el('section', { className: 'entry endnote' }, el('h1', { textContent: 'You filled it.' }), el('p', { textContent: `${cur().name || 'This journal'} is full, all ${lastPage()} pages of it. It stays on your desk to read whenever you like. Today goes on page 1 of the next one.` }), f) };
}
function drawTabs() {
  $('.tabs').replaceChildren(...['', ...allTags()].map(t => {
    const b = el('button', { type: 'button', textContent: t || 'Contents', title: t || 'Contents', onclick: () => go({ tag: t }) });
    b.style.setProperty('--c', t ? colorOf(t) : '#4a4038');
    if (at.tag === t) b.setAttribute('aria-current', 'page');
    return b;
  }));
  const n = Math.min(1, lastPage() / LIMIT);
  set('--written', 2 + 9 * n); set('--unwritten', 11 - 9 * n);
}

/* ---------- contents, tags and photos ---------- */
let month = null;
function listPage() {
  const list = el('div', { className: 'list' }), count = el('p', { className: 'date' });
  const find = el('input', { type: 'search', className: 'find', placeholder: 'Find a word', ariaLabel: 'Find a word in your journals' });
  find.addEventListener('input', () => { at.p = at.tag === '' ? Math.min(at.p, 1) : 0; fill(); place(); });
  const fill = () => fillList(list, count, find.value.trim());
  fill();
  return el('section', { className: 'entry index' }, el('header', { className: 'heading' }, el('h1', { textContent: at.tag === PHOTOS ? 'Photos' : at.tag || 'Contents' }), count), ...at.tag === PHOTOS ? [] : [find], list);
}
function fillList(list, count, q) {
  const low = q.toLowerCase(), whole = at.tag === '' && !q, start = new Map(plan.map(i => [i.day, i.start]));
  const keys = Object.keys(data.entries).sort().reverse().filter(k => {
    const e = data.entries[k];
    return at.tag === PHOTOS ? hasPhoto(e.html) : (!at.tag || e.tags.includes(at.tag)) && (!whole || bookOf(k) === at.j) && (!q || `${e.title} ${textOf(e.html)}`.toLowerCase().includes(low));
  });
  const shown = at.tag === PHOTOS ? keys.reduce((n, k) => n + photosIn(k).length, 0) : keys.length, thing = at.tag === PHOTOS ? 'photo' : q ? 'match' : 'entry';
  const many = { photo: 'photos', match: 'matches', entry: 'entries' }[thing];
  count.textContent = `${shown} ${shown === 1 ? thing : many}${whole ? lastPage() > LIMIT ? `, ${lastPage()} pages` : `, ${lastPage()} of ${LIMIT} pages` : ''}`;
  if (at.tag === '') { if (!list.firstChild) list.append(finder()); while (list.childNodes.length > 1) list.lastChild.remove(); } else list.replaceChildren();
  let group = '';
  for (const k of keys) {
    const j = bookOf(k), other = j !== at.j ? data.journals[j].name || 'Another journal' : '';
    const g = say(k, { month: 'long', year: 'numeric' }) + (other && `, ${other}`);
    if (g !== group) list.append(el('h3', { textContent: group = g }));
    if (at.tag === PHOTOS) { list.append(...photosIn(k).map(p => print(p, k))); continue; }
    const e = data.entries[k];
    let t = textOf(e.html);
    const hit = q ? t.toLowerCase().indexOf(low) : -1, named = e.title && (hit < 0 || e.title.toLowerCase().includes(low));
    if (named) t = e.title; else
    if (hit > 24) t = '…' + t.slice(t.lastIndexOf(' ', hit - 8) + 1);
    const row = el('button', { className: 'row', type: 'button', onclick: () => go({ day: k }) },
      el('time', { textContent: say(k, { weekday: 'short', day: 'numeric' }) }), el('span', { textContent: t.slice(0, 160) || (hasPhoto(e.html) ? 'Photos' : 'Nothing written yet') }));
    if (hasPhoto(e.html)) row.append(picture(photosIn(k)[0].id, 1));
    if (!other) row.append(el('b', { textContent: start.get(k) || '' }));
    list.append(row);
  }
  if (!keys.length) list.append(el('p', { textContent: q ? `Nothing here mentions “${q}”.` : 'Entries you write will be listed here, with their page numbers.' }));
}
const photosIn = k => [...data.entries[k].html.matchAll(/data-photo="([a-z0-9]{20})" data-ratio="([\d.]+)"/g)].map(m => ({ id: m[1], ratio: +m[2] }));
const print = (p, k) => el('button', { type: 'button', className: 'print', title: say(k, { weekday: 'long', month: 'long', day: 'numeric' }), onclick: () => go({ day: k }) }, picture(p.id, p.ratio));

/* The first page of the contents: find a day by date, by tag or by picture. */
function finder() {
  const box = el('div', { className: 'finder' }), cals = el('div', { className: 'cals' });
  const shift = (m, n) => { const d = new Date(m + '-15T12:00'); d.setMonth(d.getMonth() + n); return keyOf(d).slice(0, 7); };
  const newest = now.slice(0, 7), days = Object.keys(data.entries).sort(), oldest = (days[0] || now).slice(0, 7);
  if (!month || month > newest) month = daysIn(at.j).at(-1)?.slice(0, 7) || newest;
  const cal = m => {
    const lead = dateOf(m + '-01').getDay(), n = new Date(+m.slice(0, 4), +m.slice(5), 0).getDate(), grid = el('div', { className: 'grid' });
    for (const d of 'SMTWTFS') grid.append(el('i', { textContent: d }));
    for (let i = 1; i <= n; i++) {
      const k = `${m}-${String(i).padStart(2, '0')}`, e = data.entries[k];
      const b = el('button', { type: 'button', textContent: i, disabled: k > now, className: (e ? 'wrote' : '') + (k === now ? ' now' : ''), ariaLabel: say(k, { month: 'long', day: 'numeric', year: 'numeric' }) + (e ? ', written' : ''), title: e ? e.title || textOf(e.html).slice(0, 90) : '', onclick: () => go({ day: k }) });
      if (i === 1) b.style.gridColumnStart = lead + 1;
      grid.append(b);
    }
    return el('div', {}, el('h3', { textContent: say(m + '-01', { month: 'long', year: 'numeric' }) }), grid);
  };
  const flip = n => { month = shift(month, n); show(); };
  const show = () => cals.replaceChildren(
    el('button', { type: 'button', className: 'earlier', ariaLabel: 'Earlier months', disabled: shift(month, -1) <= oldest, onclick: () => flip(-1) }),
    cal(shift(month, -1)), cal(month),
    el('button', { type: 'button', className: 'later', ariaLabel: 'Later months', disabled: month >= newest, onclick: () => flip(1) }));
  show(); box.append(cals);
  const tags = allTags(), shots = days.slice().reverse().flatMap(k => photosIn(k).map(p => print(p, k)));
  if (tags.length) box.append(el('div', { className: 'topics' }, ...tags.slice(0, shots.length ? 6 : 8).map(t => {
    const b = el('button', { type: 'button', onclick: () => go({ tag: t }) }, el('span', { textContent: t }), el('b', { textContent: days.filter(k => data.entries[k].tags.includes(t)).length }));
    b.style.setProperty('--c', colorOf(t)); return b;
  })));
  if (shots.length) box.append(el('div', { className: 'recent' }, ...shots.slice(0, 4)));
  const past = days.filter(k => k < now && textOf(data.entries[k].html)), more = el('p', { className: 'more' });
  if (shots.length) more.append(el('button', { type: 'button', textContent: shots.length === 1 ? 'See your photo' : `See all ${shots.length} photos`, onclick: () => go({ tag: PHOTOS }) }));
  if (past.length > 4) more.append(el('button', { type: 'button', textContent: 'Open to any page', onclick: () => go({ day: past[Math.floor(Math.random() * past.length)] }) }));
  if (more.firstChild) box.append(more);
  return box;
}
/* Pictures in lists are only read from disk once their page is open. */
function fetchSeen() {
  const b = strip.getBoundingClientRect();
  for (const i of strip.querySelectorAll('.index img:not([src])')) { const r = i.getBoundingClientRect(); if (r.right > b.left && r.left < b.right) show(i); }
}

/* ---------- turning pages ---------- */
function snapshot() {
  const c = $('.book > .spread').cloneNode(true);
  c.inert = true; for (const w of c.querySelectorAll('.writing')) w.contentEditable = 'false';
  return c;
}
function half(cls, snap, right) {
  const d = el('div', { className: cls }, snap);
  snap.style.left = right && pages === 2 ? '-100%' : '0';
  return d;
}
function turn(forward, change) {
  turning?.finish();
  if (still.matches || body.classList.contains('closed')) return change();
  const old = snapshot(); change(); const next = snapshot();
  const two = pages === 2, under = half('under', old, !forward), leaf = el('div', { className: 'leaf' });
  if (two) {
    under.style[forward ? 'left' : 'right'] = leaf.style[forward ? 'right' : 'left'] = 0;
    leaf.append(half('face', old.cloneNode(true), forward), half('face back', next, !forward));
    leaf.style.transformOrigin = forward ? '0 50%' : '100% 50%';
  } else {
    leaf.append(half('face', forward ? old : next, false), el('div', { className: 'face back' }));
    leaf.style.transformOrigin = '0 50%'; leaf.style.left = under.style.left = 0;
  }
  if (two || !forward) $('.cover').before(under);
  $('.cover').before(leaf);
  const to = forward ? ['rotateY(0)', 'rotateY(-180deg)'] : two ? ['rotateY(0)', 'rotateY(180deg)'] : ['rotateY(-180deg)', 'rotateY(0)'];
  const a = leaf.animate({ transform: to }, { duration: 750, easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'both' });
  turning = a;
  a.onfinish = () => { under.remove(); leaf.remove(); if (turning === a) turning = null; };
}
async function go(to) {
  const t = { tag: null, day: at.day, off: 0, p: 0, ...to };
  t.j = t.tag === null && t.day !== END ? bookOf(t.day) : at.j;
  if (t.tag === null && t.day !== now && t.day !== END && !data.entries[t.day]) visited.add(t.day);
  if (t.tag === at.tag && (t.tag !== null ? t.p === at.p : t.day === at.day && t.off === at.off)) return;
  if (t.j !== at.j) { turning?.finish(); at = t; await style(); }
  else turn(t.tag !== at.tag ? t.tag === null : t.tag !== null ? t.p >= at.p : t.day > at.day || t.day === at.day && t.off > at.off, () => { at = t; draw(); });
  if (at.tag === null) focusEnd(to.off === undefined); else document.activeElement?.blur();
}
function step(dir) {
  const l = left(), to = dir > 0 ? l + pages : at.tag === null ? l - 1 : l - pages;
  if (dir > 0 ? $('.next').disabled : $('.prev').disabled) return;
  document.activeElement?.blur(); getSelection().removeAllRanges();
  const i = plan.find(x => to >= x.start && to < x.start + x.n);
  turn(dir > 0, () => { if (at.tag !== null) at.p = to; else { at.day = i.day; at.off = to - i.start; } marks.hidden = true; place(); });
}
/* Puts the pen after the last word, or after the first page's words when a past day is opened to be read. */
function focusEnd(reading) {
  const w = pen(); if (!w) return views.get(END)?.el.querySelector('input').focus({ preventScroll: true });
  if (reading && item().n > 1) return;
  w.focus({ preventScroll: true });
  const r = document.createRange(), s = getSelection(), end = w.lastChild?.nodeName === 'DIV' && !w.lastChild.isContentEditable ? w : w.lastChild || w;
  r.selectNodeContents(end); r.collapse(false); s.removeAllRanges(); s.addRange(r);
}

/* ---------- writing ---------- */
document.execCommand('defaultParagraphSeparator', false, 'div');
function keep(day, html, tags, title = data.entries[day]?.title || '') {
  if (!title && !tags.length && !textOf(html) && !hasPhoto(html)) { delete data.entries[day]; if (day !== now) visited.add(day); }
  else data.entries[day] = { title, html, tags };
  save();
}
function changed(v) {
  empty(v);
  keep(v.day, clean(v.writing.innerHTML), data.entries[v.day]?.tags || []);
  counts.set(v.day, columns(v.writing));
  place(); follow();
}
/* Keep the page with the pen on it in view. */
function follow() {
  const s = getSelection(), w = pen();
  if (at.tag !== null || !s.rangeCount || !w?.contains(s.focusNode)) return;
  const r = document.createRange(); r.setStart(s.focusNode, s.focusOffset);
  let box = [...r.getClientRects()].pop();
  if (!box) { const n = s.focusNode.childNodes[s.focusOffset] || s.focusNode; if (n === w) return; box = (n.nodeType === 1 ? n : n.parentNode).getBoundingClientRect(); }
  const off = Math.floor((box.left - w.getBoundingClientRect().left + 2) / zoom / PW), i = item();
  if (off < 0 || off === at.off || off >= i.n) return;
  const was = left(); at.off = off;
  if (left() !== was) place();
}
document.addEventListener('selectionchange', () => {
  const s = getSelection(), w = pen(), on = w && s.rangeCount && !s.isCollapsed && w.contains(s.anchorNode) && w.contains(s.focusNode) && at.tag === null;
  if (w && document.activeElement === w && s.isCollapsed) follow();
  marks.hidden = !on;
  if (!on) return;
  const b = s.getRangeAt(0).getClientRects()[0];
  if (!b) return void (marks.hidden = true);
  marks.style.left = Math.max(8, Math.min(innerWidth - 90, b.left + b.width / 2 - 40)) + 'px';
  marks.style.top = Math.max(8, b.top - 44) + 'px';
  for (const m of marks.children) m.setAttribute('aria-pressed', document.queryCommandState(m.dataset.c));
});
marks.addEventListener('mousedown', e => e.preventDefault());
marks.addEventListener('click', e => { const c = e.target.closest('button')?.dataset.c; if (c) document.execCommand(c); });

/* ---------- tags ---------- */
function drawTags(v) {
  const mine = data.entries[v.day]?.tags || [];
  v.mine.replaceChildren(...mine.map(t => {
    const s = el('span', {}, el('button', { type: 'button', textContent: t, title: `Open ${t}`, onclick: () => go({ tag: t }) }),
      el('button', { type: 'button', className: 'drop', textContent: '×', ariaLabel: `Remove ${t}`, onclick: () => setTags(v, mine.filter(x => x !== t)) }));
    s.style.setProperty('--c', colorOf(t));
    return s;
  }));
}
function setTags(v, tags) {
  keep(v.day, clean(v.writing.innerHTML), tags);
  for (const x of views.values()) if (x.mine) drawTags(x);
  drawTabs(); place();
}
function tagging(v) {
  const { box, hints } = v; let picked = -1;
  const add = name => {
    name = name.trim().replace(/\s+/g, ' ');
    if (!name) return;
    name = [...allTags(), ...FIRST_TAGS].find(t => t.toLowerCase() === name.toLowerCase()) || name[0].toUpperCase() + name.slice(1);
    const mine = data.entries[v.day]?.tags || [];
    if (!mine.includes(name)) setTags(v, [...mine, name]);
    box.value = ''; hint();
  };
  const hint = () => {
    const q = box.value.trim().toLowerCase(), mine = data.entries[v.day]?.tags || [], known = allTags();
    const names = [...known, ...FIRST_TAGS.filter(t => !known.includes(t) && known.length < 4)].filter(t => !mine.includes(t) && t.toLowerCase().startsWith(q)).slice(0, 7);
    picked = -1;
    hints.replaceChildren(...names.map(t => el('button', { type: 'button', tabIndex: -1, textContent: t, onmousedown: e => { e.preventDefault(); add(t); } })));
  };
  box.addEventListener('focus', hint);
  box.addEventListener('input', hint);
  box.addEventListener('blur', () => { box.value = ''; });
  box.addEventListener('keydown', e => {
    const hs = [...hints.children];
    if (e.key === 'Enter') { e.preventDefault(); add(hs[picked]?.textContent || box.value); }
    else if (e.key === 'Escape') { e.stopPropagation(); at.day = v.day; focusEnd(); }
    else if (/^Arrow(Up|Down)$/.test(e.key) && hs.length) {
      e.preventDefault(); picked = (picked + (e.key === 'ArrowDown' ? 1 : -1) + hs.length) % hs.length;
      hs.forEach((h, i) => h.classList.toggle('on', i === picked));
    }
  });
}

/* ---------- photos: kept as separate files, encrypted with the journal when it is locked ---------- */
const urls = new Map(), MARK = [51, 54, 53, 83];   // an encrypted photo starts with "365S"
const isSealed = b => MARK.every((x, i) => b[i] === x);
async function sealPhoto(b, l) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, l.key, b)), out = new Uint8Array(16 + body.length);
  out.set(MARK); out.set(iv, 4); out.set(body, 16); return out;
}
const openPhoto = async (b, l) => isSealed(b) ? new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(4, 16) }, l.key, b.subarray(16))) : b;
async function readPhoto(id) {
  const b = await disk.photos?.read(id);
  if (!b) throw new Error('Missing photo ' + id);
  return openPhoto(new Uint8Array(b), lock);
}
const writePhoto = async (id, b) => disk.photos.write(id, lock ? await sealPhoto(b, lock) : b);
function show(img) {
  const id = img.dataset.photo;
  if (!urls.has(id)) urls.set(id, readPhoto(id).then(b => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))));
  return urls.get(id).then(u => { img.src = u; }, e => { console.error(e); urls.delete(id); img.classList.add('lost'); });
}
const usedPhotos = () => [...new Set([...Object.keys(data.entries).flatMap(k => photosIn(k).map(p => p.id)), ...data.journals.map(j => j.photo).filter(Boolean)])];
/* Every photo is saved upright, at most 1600 pixels long, without its location or camera details. */
async function store(blob) {
  const pic = await createImageBitmap(blob, { imageOrientation: 'from-image' }), k = Math.min(1, 1600 / Math.max(pic.width, pic.height));
  const c = el('canvas', { width: Math.round(pic.width * k), height: Math.round(pic.height * k) });
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, 0, 0, c.width, c.height); pic.close();
  const out = await new Promise(r => c.toBlob(r, 'image/jpeg', .85)), id = newId();
  await writePhoto(id, new Uint8Array(await out.arrayBuffer()));
  return { id, ratio: ratioOf(c.width / c.height) };
}
/* Photos sit in rows that take up whole lines, so the words below stay on the rules. */
const GAP = 12;
function dress(w, load = true) {
  for (const img of w.querySelectorAll('img[data-photo]')) {
    if (img.parentNode === w || img.parentNode.textContent) { const d = el('div'); img.replaceWith(d); d.append(img); }
    img.parentNode.className = 'photos'; img.parentNode.contentEditable = 'false';
  }
  for (const row of w.querySelectorAll('.photos')) {
    const pics = [...row.children].filter(i => i.dataset.photo), sum = pics.reduce((n, i) => n + +i.dataset.ratio, 0), wide = CW - GAP * (pics.length - 1);
    const lines = Math.max(3, Math.round((Math.min(wide / sum, LH * Math.min(11, LINES - 1)) + GAP) / LH)), h = lines * LH - GAP;
    row.style.height = lines * LH + 'px';
    for (const i of pics) { i.style.height = h + 'px'; i.style.width = Math.min(i.dataset.ratio / sum * wide, i.dataset.ratio * h) + 'px'; if (load && !i.src) show(i); }
  }
  if (w.lastChild?.className === 'photos') w.append(el('div', {}, el('br')));
}
async function addPhotos(v) {
  const s = getSelection(), n = s.rangeCount && v.writing.contains(s.focusNode) && s.focusNode !== v.writing ? s.focusNode : null;
  const got = await getPhotos(20);
  if (got?.length) await insert(v, got, n);
}
async function insert(v, blobs, near = getSelection().focusNode) {
  const got = [];
  for (const b of blobs) try { got.push(await store(b)); } catch (e) { console.error(e); }
  if (!got.length) return;
  const rows = []; let i = 0;
  if (got.length % 2) rows.push([got[i++]]);
  while (i < got.length) rows.push([got[i++], got[i++]]);
  const made = rows.map(r => el('div', {}, ...r.map(p => picture(p.id, p.ratio)))), after = el('div', {}, el('br')), w = v.writing;
  if (!w.isConnected) {   // the page was turned while the photos arrived
    const e = data.entries[v.day] || { html: '', tags: [] };
    keep(v.day, e.html + made.map(m => m.outerHTML).join('') + after.outerHTML, e.tags); counts.delete(v.day); draw(); return;
  }
  if (w.hasAttribute('data-empty')) w.replaceChildren();
  let spot = near && w.contains(near) && near !== w ? near : null;
  while (spot && spot.parentNode !== w) spot = spot.parentNode;
  while (spot && spot.nodeName !== 'DIV' && spot.nextSibling && spot.nextSibling.nodeName !== 'DIV') spot = spot.nextSibling;
  if (spot?.nodeName === 'DIV' && !spot.textContent && !hasPhoto(spot.innerHTML)) spot.before(...made);
  else if (spot) spot.after(...made, after); else w.append(...made, after);
  dress(w); at.day = v.day; w.focus({ preventScroll: true });
  const next = made.at(-1).nextSibling || after; getSelection().collapse(next, 0);
  changed(v);
}

/* Asks for photos: from Google Photos, or a file. Resolves with them, or null. */
const sheet = $('.sheet'), json = $('.json'), image = $('.image');
let choosing = false;
function getPhotos(max) {
  const g = window.desk?.google;
  return new Promise(done => {
    let over = false;
    const finish = got => { if (over) return; over = true; choosing = false; sheet.close(); g?.cancel(); done(got); };
    const say = (title, tell, button, act, wrong = '') => {
      $('#sheet-title').textContent = title; $('.tell').textContent = tell; $('.sheet .wrong').textContent = wrong;
      const b = $('.file'); b.hidden = !button; b.textContent = button || ''; b.onclick = act;
    };
    const setup = wrong => say('Connect Google Photos', 'Choose the file Google gave you when you registered the journal. It is in your Downloads folder and its name starts with “client_secret”. You only do this once, and the file stays on this computer.', 'Choose the file', () => json.click(), wrong);
    const pick = async () => {
      say('Pick your photos in Google Photos', `Google Photos is opening in your browser. ${max === 1 ? 'Choose one photo' : `Choose up to ${max} photos`} there, click Done, and ${max === 1 ? 'it' : 'they'} will appear here.`);
      const got = await g.pick(max);
      if (over || !got) return finish(null);
      if (got.error) { if (await g.ready()) return say('That did not work', got.error, 'Try again', pick); return setup(got.error); }
      if (!got.photos.length) return say('No photos came through', got.videos ? 'Only videos were chosen. The journal can hold photos, so choose at least one of those.' : 'Choose at least one photo, then click Done.', 'Try again', pick);
      finish(got.photos.map(b => new Blob([b])));
    };
    json.value = image.value = ''; image.multiple = max > 1;
    json.onchange = async () => { const f = json.files[0]; if (!f) return; const ok = await g.setup(await f.text()); json.value = ''; ok ? pick() : setup('That is not the right file. Look for the one that starts with “client_secret” and ends in “.json”.'); };
    image.onchange = () => { if (image.files.length) finish([...image.files]); };
    $('.local').onclick = () => image.click(); $('.stop').onclick = () => finish(null);
    sheet.oncancel = e => { e.preventDefault(); finish(null); };
    choosing = true;
    if (!g) say('Add photos', 'Choose photos from this computer.'); 
    sheet.showModal();
    if (g) g.ready().then(ok => ok ? pick() : setup());
  });
}

const viewer = $('.viewer');
function enlarge(v, img) {
  viewer.querySelector('img').src = img.src; viewer.showModal();
  $('.tocover').onclick = () => { cur().photo = img.dataset.photo; save(); dressCover($('.front'), cur()); viewer.close(); };
  $('.takeout').onclick = () => {
    const row = img.parentNode; img.remove(); if (!row.querySelector('img')) row.remove();
    dress(v.writing); changed(v); viewer.close();
  };
}
$('.shut').onclick = () => viewer.close();
viewer.onclick = e => { if (e.target === viewer || e.target.tagName === 'IMG') viewer.close(); };

/* ---------- moving around ---------- */
$('.prev').onclick = () => step(-1);
$('.next').onclick = () => step(1);
const goToday = () => { now = today(); go({ day: now, off: 1e6 }); };
$('.ribbon').onclick = goToday;
addEventListener('keydown', e => {
  if (body.classList.contains('closed') || sheet.open || viewer.open) return;
  if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); step(e.key === 'PageUp' ? -1 : 1); }
  else if (e.key === 'Escape' && at.tag !== null) goToday();
  else if (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (at.tag === null || at.tag === PHOTOS) go({ tag: '' }); $('.pages .find').focus({ preventScroll: true }); }
});
/* Left open overnight, the book turns to the new day when you come back to it. */
addEventListener('focus', () => {
  if (today() === now) return;
  const was = at.day === now && at.tag === null; now = today();
  if (was && !body.classList.contains('closed')) goToday(); else { if (was) at = { j: bookOf(now), tag: null, day: now, off: 1e6, p: 0 }; style(); }
});

/* ---------- how this journal looks ---------- */
async function style() {
  const { font, size, cover } = cur(), k = SCALE[font] || 1, fs = Math.round(size * k);
  LH = Math.round(size * 1.52);
  set('--cover', cover); set('--font', `"${font}"`); set('--fs', fs + 'px'); set('--lh', LH + 'px'); set('--k', Math.max(1, k));
  const top = Math.max(118, Math.round(58 + Math.min(fs * 1.7, 44) * 1.2 + Math.min(fs * .88, 22) * 1.35));
  LINES = Math.floor((PH - top - 88) / LH);
  set('--top', top + 'px'); set('--lines', LINES);
  await Promise.all([400, 700].map(w => document.fonts.load(`${w} ${fs}px "${font}"`)));
  const c = document.createElement('canvas').getContext('2d'); c.font = `400 ${fs}px "${font}"`;
  const m = c.measureText('x'), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
  set('--rule', Math.round((LH - up - down) / 2 + up + fs * .16) + 'px');
  counts.clear(); dressCover($('.front'), cur()); draw();
}
function fit() {
  const was = pages; pages = innerWidth < 900 ? 1 : 2;
  body.classList.toggle('single', pages === 1);
  zoom = Math.min((innerWidth - (pages === 2 ? 250 : 66)) / (PW * pages), (innerHeight - 128) / PH, 1.6);
  set('--z', zoom); set('--pages', pages);
  if (was !== pages && plan.length) draw();
}
addEventListener('resize', fit);

/* Cloth with the name stamped into it, and a photo if there is one. The same cover is used small on the desk. */
function dressCover(node, j) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(j.cover.slice(i, i + 2), 16)), days = daysIn(data.journals.indexOf(j));
  const from = (days[0] || j.began || now).slice(0, 4), to = (days.at(-1) || from).slice(0, 4);
  node.style.setProperty('--cover', j.cover);
  node.classList.toggle('pale', r * .299 + g * .587 + b * .114 > 165); node.classList.toggle('bleed', !!j.photo && j.bleed); node.classList.toggle('framed', !!j.photo && !j.bleed);
  node.querySelector('.name').textContent = sealed ? '365Wins' : j.name || '365Wins';
  node.querySelector('.years').textContent = sealed ? '' : from === to ? from : `${from} to ${to}`;
  node.setAttribute('aria-label', `Open ${j.name || 'your journal'}`);
  const p = node.querySelector('.plate'); p.hidden = !j.photo;
  if (j.photo && p.dataset.photo !== j.photo) { p.removeAttribute('src'); p.dataset.photo = j.photo; show(p); }
}
for (const [name, c] of Object.entries(COVERS)) {
  const l = el('label', { title: name }, el('input', { type: 'radio', name: 'cover', value: c, ariaLabel: name }));
  l.style.setProperty('--c', c); $('.colors').append(l);
}
const any = el('label', { className: 'any', title: 'Any color' }, el('input', { type: 'color', ariaLabel: 'Any color' }));
$('.colors').append(any);
for (const [name, f] of Object.entries(FONTS)) {
  const l = el('label', {}, el('input', { type: 'radio', name: 'font', value: f }), name);
  l.style.fontFamily = `"${f}"`; l.style.fontSize = 19.5 * (SCALE[f] || 1) + 'px'; $('.fonts').append(l);
}
const nameBox = card.querySelector('.title input');
function fillCard() {
  const j = cur(), settled = lastPage() > 20;
  for (const r of card.querySelectorAll('[type=radio]')) r.checked = r.value === j[r.name];
  const own = !Object.values(COVERS).includes(j.cover);
  any.classList.toggle('on', own); any.style.setProperty('--c', j.cover); any.firstChild.value = j.cover;
  card.querySelector('[type=range]').value = j.size;
  if (nameBox !== document.activeElement) nameBox.value = j.name;
  for (const s of ['.fonts', '.size', '.sample']) $(s).hidden = settled;
  $('.settled').hidden = !settled;
  $('.photo').hidden = !disk.photos; $('.bleed').hidden = $('.bare').hidden = !j.photo;
  $('.choose').textContent = j.photo ? 'Change it' : 'Choose a photo'; $('.photo .bleed').textContent = j.bleed ? 'Frame it' : 'Fill the cover';
  $('.lock').textContent = lock ? 'Remove the lock' : 'Add a lock'; $('.locknow').hidden = !lock;
  $('.another').hidden = at.j !== data.journals.length - 1;
}
const restyle = () => { save(); dressCover($('.front'), cur()); fillCard(); };
card.addEventListener('input', e => {
  const t = e.target, j = cur();
  if (t === nameBox) j.name = t.value.trim();
  else if (t.type === 'radio') j[t.name] = t.value; else if (t.type === 'color') j.cover = t.value; else if (t.type === 'range') j.size = +t.value; else return;
  if (t.name === 'font' || t.type === 'range') style(); else set('--cover', j.cover);
  restyle();
});
card.addEventListener('submit', e => { e.preventDefault(); mode('cover'); });
$('.choose').onclick = async () => {
  const got = await getPhotos(1);
  if (got?.length) try { cur().photo = (await store(got[0])).id; restyle(); } catch (e) { console.error(e); note('That photo could not be opened. Try another one.'); }
};
$('.photo .bleed').onclick = () => { cur().bleed = !cur().bleed; restyle(); };
$('.bare').onclick = () => { cur().photo = null; restyle(); };

/* ---------- opening and closing ---------- */
/* open: the pages. cover: the closed journal. custom and pass: the closed journal with a card beside it. */
let scene = 'cover';
function mode(m) {
  scene = m;
  body.classList.toggle('closed', m !== 'open'); body.classList.toggle('carded', m === 'custom' || m === 'pass');
  card.hidden = m !== 'custom'; pass.hidden = m !== 'pass';
  for (const c of book.children) c.inert = c.classList.contains('cover') ? m !== 'cover' : m !== 'open';
  $('.under-cover').inert = $('.shelf').inert = m !== 'cover'; $('.close').hidden = m !== 'open';
  $('.note').textContent = $('.said').textContent = '';
  if (m === 'custom') fillCard();
  if (m === 'cover') { $('.naming').hidden = !!cur().name; $('.naming input').value = ''; drawShelf(); if (!cur().name) $('.naming input').focus({ preventScroll: true }); else $('.front').focus({ preventScroll: true, focusVisible: false }); }
}
const note = t => { $(scene === 'custom' ? '.note' : '.said').textContent = t; };
function tellNote(t) { if (scene === 'open') closeBook(); note(t); }
function closeBook() { turning?.finish(); marks.hidden = true; mode('cover'); }
function openBook(to) {
  if (to) at = { tag: null, off: 0, p: 0, ...to, j: bookOf(to.day) };
  else if (at.j === bookOf(now)) at = { j: at.j, tag: null, day: now, off: 1e6, p: 0 };
  draw(); mode('open');
  if (at.tag === null && at.j === bookOf(now)) focusEnd();
}
$('.front').onclick = $('.begin').onclick = () => openBook();
$('.customize').onclick = () => mode('custom');
$('.close').onclick = () => { closeBook(); flush(); };
$('.naming input').addEventListener('input', e => { cur().name = e.target.value.trim(); save(); dressCover($('.front'), cur()); });
$('.naming').addEventListener('submit', e => { e.preventDefault(); openBook(); });
function drawShelf() {
  $('.shelf').replaceChildren(...data.journals.map((j, i) => {
    if (i === at.j) return '';
    const later = j.began > now, f = el('button', { type: 'button', className: 'front small', disabled: later, onclick: async () => { at = { j: i, tag: null, day: i === bookOf(now) ? now : daysIn(i)[0] || j.began || now, off: i === bookOf(now) ? 1e6 : 0, p: 0 }; await style(); mode('open'); if (i === bookOf(now)) focusEnd(); } },
      el('span', { className: 'cloth' }), el('img', { className: 'plate', alt: '', hidden: true }), el('span', { className: 'name' }), el('span', { className: 'years' }));
    dressCover(f, j);
    return el('figure', {}, f, el('figcaption', { textContent: later ? `Begins ${say(j.began, { weekday: 'long' })}` : j.name || 'Unnamed' }));
  }).filter(Boolean));
}
/* The next journal starts today, or tomorrow when today is already written in this one. */
async function nextJournal(name) {
  const j = data.journals.at(-1), colors = Object.values(COVERS), t = dateOf(now); t.setDate(t.getDate() + 1);
  const began = data.entries[now] || j.began >= now ? keyOf(t) : now;
  if (j.began >= began) return 'The next journal is already waiting.';
  data.journals.push({ id: newId(), name: name.trim().slice(0, 40), began, cover: colors[(colors.indexOf(j.cover) + 1) % colors.length], font: j.font, size: j.size, photo: null, bleed: false });
  save();
  if (began === now) { at = { j: data.journals.length - 1, tag: null, day: now, off: 0, p: 0 }; await style(); }
  closeBook();
  if (began !== now) note(`${name.trim() || 'Your next journal'} begins tomorrow.`);
}

/* ---------- backups: one file with every journal and photo in it ---------- */
async function backUp() {
  const photos = {};
  try {
    for (const id of usedPhotos()) try { photos[id] = b64(await readPhoto(id)); } catch (e) { console.error(e); }
    if (!await disk.backup(await packed({ photos }, 1), `365Wins ${today()}.json`)) return;
  } catch (e) { console.error(e); return tellNote('The backup could not be saved there. Choose another folder.'); }
  data.backup = today(); save(); nudge();
  note(lock ? 'Backup saved. It opens with your passphrase.' : 'Backup saved.');
}
$('.save').onclick = $('.nudge').onclick = backUp;
/* After two weeks of writing without a backup, a quiet offer appears on the desk. */
function nudge() {
  const written = Object.keys(data.entries).sort(), since = data.backup || written[0];
  $('.nudge').hidden = written.length < 3 || !since || (dateOf(now) - dateOf(since)) / 864e5 < 14;
}
const file = card.querySelector('[type=file]');
$('.restore').onclick = () => file.click();
file.onchange = async () => {
  try {
    const raw = JSON.parse(await file.files[0].text());
    if (raw?.sealed) {
      const mine = lock && raw.salt === lock.salt && await unseal(raw, lock).catch(() => null);
      if (mine) await merge(mine);
      else ask({ title: 'Open this backup', why: 'Enter the passphrase the journal had when you saved it.', button: 'Restore', run: async p => {
        const got = await unseal(raw, await keyFrom(p, raw.salt, raw.rounds)).catch(() => null);
        if (!got) return WRONG;
        return () => merge(got);
      } });
    } else if (raw && raw.entries && typeof raw.entries === 'object') await merge({ ...tidy(raw), photos: raw.photos });
    else throw 0;
  } catch (e) { console.error(e); note('That file is not a 365Wins backup. Choose the .json file you saved earlier.'); }
  file.value = '';
};
async function merge(got) {
  const fresh = Object.keys(got.entries).filter(k => !data.entries[k]), have = new Set(await disk.photos?.list() || []);
  if (!Object.keys(data.entries).length) { data.journals = got.journals; fresh.length = 0; fresh.push(...Object.keys(got.entries)); }
  else for (const j of got.journals) if (j.began && !data.journals.some(x => x.id === j.id || x.began === j.began)) data.journals.push(j);
  data.journals.sort((a, b) => a.began < b.began ? -1 : 1);
  for (const k of fresh) data.entries[k] = got.entries[k];
  if (disk.photos) for (const id of usedPhotos()) if (!have.has(id) && typeof got.photos?.[id] === 'string') await writePhoto(id, bytes(got.photos[id]));
  urls.clear(); at = { j: bookOf(now), tag: null, day: now, off: 0, p: 0 };
  save(); await style(); fillCard();
  note(fresh.length ? `Restored ${fresh.length === 1 ? '1 day' : fresh.length + ' days'}. Days already in this journal were left alone.` : 'Every day in that backup is already here.');
}

/* ---------- questions on a card: a passphrase or a name ---------- */
const WRONG = 'That passphrase does not match. Try again.', one = $('.one'), two = $('.two');
let asking = null;
function ask(o) {
  asking = o; mode(o ? 'pass' : 'custom');
  if (!o) return;
  pass.querySelector('h2').textContent = o.title; $('.why').textContent = o.why || '';
  $('.what').textContent = o.name ? 'Name' : 'Passphrase'; one.type = o.name ? 'text' : 'password'; one.maxLength = o.name ? 40 : 500;
  pass.querySelector('.done').textContent = o.button; $('.again').hidden = !o.fresh; $('.cancel').parentNode.hidden = !!o.must;
  one.autocomplete = o.name ? 'off' : o.fresh ? 'new-password' : 'current-password';
  one.value = two.value = $('.pass .wrong').textContent = ''; one.focus({ preventScroll: true });
}
$('.cancel').onclick = () => ask(null);
pass.addEventListener('submit', async e => {
  e.preventDefault();
  const o = asking, go = pass.querySelector('.done'), tell = t => { $('.pass .wrong').textContent = t; };
  if (go.disabled) return;
  if (o.fresh && one.value.length < 8) return tell('Use at least 8 characters. A few words together work well.');
  if (o.fresh && one.value !== two.value) return tell('The two passphrases are different. Type them again.');
  go.disabled = true;
  const got = await o.run(one.value).catch(err => { console.error(err); return 'That did not work. Try again.'; });
  go.disabled = false;
  if (typeof got === 'string') { tell(got); one.select(); one.focus(); return; }
  if (asking === o && scene === 'pass') ask(null);
  one.value = two.value = '';
  await got?.();
});
$('.another').onclick = () => ask({ title: 'Start a new journal', name: true, button: 'Start it',
  why: `${cur().name || 'This journal'} stays on your desk to read. ${data.entries[now] ? 'Today is already written in it, so the new one begins tomorrow.' : 'The new one begins today, on page 1.'}`,
  run: async name => await nextJournal(name) });
/* The journal is saved with its new key before any photo is touched, so stopping halfway never loses one:
   photos that were not reached yet are finished the next time it opens. */
async function sealPhotos() {
  for (const id of await disk.photos?.list() || []) { const b = new Uint8Array(await disk.photos.read(id)); if (!isSealed(b)) await disk.photos.write(id, await sealPhoto(b, lock)); }
}
$('.lock').onclick = () => lock
  ? ask({ title: 'Remove the lock', why: 'Your journal will be stored on this computer without encryption.', button: 'Remove the lock', run: async p => {
    const old = lock, probe = await seal('{}', lock);
    if (!await unseal(JSON.parse(probe), await keyFrom(p, lock.salt, lock.rounds)).catch(() => null)) return WRONG;
    for (const id of await disk.photos?.list() || []) { const b = new Uint8Array(await disk.photos.read(id)); if (isSealed(b)) await disk.photos.write(id, await openPhoto(b, old)); }
    lock = null; dirty = true;
    if (!await flush()) { lock = old; await sealPhotos(); return 'Your journal could not be saved, so the lock is still on.'; }
    return () => note('The lock is off.');
  } })
  : ask({ title: 'Add a lock', why: 'Your entries and photos will be encrypted. If you forget the passphrase, nobody can recover them, so write it down somewhere safe.', button: 'Lock my journal', fresh: true, run: async p => {
    const l = await newLock(p), test = await unseal(JSON.parse(await seal(JSON.stringify(data), l)), l);
    if (Object.keys(test.entries).length !== Object.keys(data.entries).length) return 'The lock could not be added. Your journal is unchanged.';
    lock = l; dirty = true;
    if (!await flush()) { lock = null; return 'Your journal could not be saved, so no lock was added.'; }
    await sealPhotos();
    return () => note('Locked. It will ask for your passphrase when you open it, or after 5 minutes away. Backups you saved earlier are not encrypted.');
  } });
/* Locking reloads the page, so nothing you wrote is left in it. */
const lockNow = async () => { if (lock && await flush()) location.reload(); };
$('.locknow').onclick = lockNow;
let touched = Date.now();
for (const t of ['keydown', 'pointerdown', 'pointermove', 'wheel']) addEventListener(t, () => { if (Date.now() - touched < 3e5) touched = Date.now(); }, { passive: true, capture: true });
setInterval(() => { if (choosing) touched = Date.now(); if (lock && Date.now() - touched >= 3e5) lockNow(); }, 5000);

/* A new version downloads by itself. It opens next time, or now if you ask. */
window.desk?.onUpdate?.(() => { $('.fresh').hidden = false; });
$('.fresh').onclick = async () => { if (await flush()) window.desk.update(); };

/* ---------- on the desk ---------- */
/* The app is told it has started a little late on purpose. Versions 1.2 and 1.3 tidy old downloads at that moment,
   and could delete one still arriving. It must come well within the 15 seconds the app waits. */
(async () => {
  fit(); await style(); await document.fonts.load('400 40px Fraunces');
  $('.stage').inert = false;
  if (sealed) ask({ title: 'Your journal is locked', button: 'Open journal', must: true, run: async p => {
    const l = await keyFrom(p, sealed.salt, sealed.rounds), got = await unseal(sealed, l).catch(() => null);
    if (!got) return WRONG;
    data = got; lock = l; sealed = null; touched = Date.now(); at.j = bookOf(now);
    await style(); openBook();
    sealPhotos().then(() => disk.photos?.keep(usedPhotos())).catch(console.error);
  } });
  else { closeBook(); disk.photos?.keep(usedPhotos()).catch(console.error); }
  requestAnimationFrame(() => requestAnimationFrame(() => { body.classList.remove('still'); setTimeout(() => window.desk?.started?.(), 5000); }));
})();
