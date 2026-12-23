'use strict';
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const root = document.documentElement, body = document.body;
const book = $('.book'), writing = $('.writing'), list = $('.list'), marks = $('.marks'), tagBox = $('.tag'), find = $('.find'), card = $('.card'), pick = $('.pick');
const still = matchMedia('(prefers-reduced-motion: reduce)');

const COVERS = { Sage: '#4f6457', Clay: '#a2604d', 'Dusk blue': '#4d6480', Charcoal: '#3a3d40', Ochre: '#a87d36', Mauve: '#775c70' };
const FONTS = { Clean: 'Figtree', Book: 'Source Serif', Typewriter: 'Courier Prime', Script: 'Caveat', Print: 'Shantell' };
const SCALE = { Caveat: 1.22, 'Courier Prime': .92, Figtree: .92, 'Source Serif': .92, Shantell: .88 };
const TAB_COLORS = ['#a23e48', '#2f6690', '#4d7345', '#8a5a9e', '#a8631f', '#2b7a78', '#74583f', '#5a6478'];
const FIRST_TAGS = ['Love', 'Spirit', 'Gratitude', 'Transformative'];
const PROMPTS = ['What are you grateful for today?', 'What happened today that you want to remember?', 'Who made today better?', 'What did today teach you?', 'What small thing went right?', 'What has been on your mind?', 'Where did you notice something good?'];

/* ---------- saving: only the days that changed, a moment after you stop typing ---------- */
let data = { settings: null, entries: {}, backup: null };
let docs = {};       // what is stored, by day, plus "look" for the cover and the lock
let lock = null;     // { key, salt, rounds } while a locked journal is open
let sealed = false;  // true until the passphrase opens a locked journal
let timer, saving = Promise.resolve(true);
const changed = new Set();
const save = key => { changed.add(key); clearTimeout(timer); timer = setTimeout(flush, 250); };
function flush() {
  clearTimeout(timer);
  return saving = saving.then(async () => {
    if (!changed.size || sealed) return true;
    const keys = [...changed], out = {};
    changed.clear();
    try {
      for (const k of keys) out[k] = k === 'look'
        ? { ...data.settings, backup: data.backup, lock: lock ? { salt: lock.salt, rounds: lock.rounds, check: lock.check } : null }
        : !data.entries[k] ? { gone: true } : lock ? await sealText(JSON.stringify(data.entries[k]), lock, k) : { ...data.entries[k] };
      await store.put(out);
      Object.assign(docs, out);
      return true;
    } catch (e) {
      console.error(e); keys.forEach(k => changed.add(k));
      timer = setTimeout(flush, 5000);
      trouble(true);
      return false;
    }
  });
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
const trouble = on => { $('.trouble').hidden = !on; };
store.onSync(ok => { trouble(!ok); });

/* ---------- the lock: PBKDF2 turns the passphrase into an AES-256-GCM key ---------- */
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyFrom(pass, salt, rounds) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return { salt, rounds, key: await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) };
}
async function newLock(pass) {
  const l = await keyFrom(pass, b64(crypto.getRandomValues(new Uint8Array(16))), 600000);
  l.check = await sealText('365Wins', l, 'check');
  return l;
}
/* Each day is sealed on its own, and tied to its date so that days cannot be swapped. */
async function sealText(text, l, name) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), tie = new TextEncoder().encode(name);
  return { iv: b64(iv), body: b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: tie }, l.key, new TextEncoder().encode(text)))) };
}
const openText = async (d, l, name) => new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(d.iv), additionalData: new TextEncoder().encode(name) }, l.key, bytes(d.body)));
async function openLock(pass) {
  const k = docs.look.lock, l = { ...await keyFrom(pass, k.salt, k.rounds), check: k.check };
  return await openText(k.check, l, 'check').then(t => t === '365Wins', () => false) ? l : null;
}
/* Backups are one file, sealed whole. */
async function seal(text, l) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, l.key, new TextEncoder().encode(text)));
  return JSON.stringify({ sealed: 1, look: data.settings, salt: l.salt, rounds: l.rounds, iv: b64(iv), body: b64(body) });
}
async function unseal(file, l) {
  return tidy(JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(file.iv) }, l.key, bytes(file.body)))));
}
const packed = async indent => lock ? seal(JSON.stringify(data), lock) : JSON.stringify(data, null, indent);

/* Only text, line breaks, bold and underline ever reach the page. */
function clean(html) {
  const out = document.createElement('div');
  (function walk(from, to) {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) to.append(n.data);
      else if (n.nodeType === 1 && /^(B|STRONG|U|BR|DIV|P)$/.test(n.tagName)) { const c = document.createElement(n.tagName); to.append(c); walk(n, c); }
      else if (n.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(n.tagName)) walk(n, to);
    }
  })(new DOMParser().parseFromString(String(html), 'text/html').body, out);
  return out.innerHTML;
}
function tidy(d) {
  const entries = {};
  for (const [k, e] of Object.entries(d?.entries || {}))
    if (/^\d{4}-\d\d-\d\d$/.test(k) && e) entries[k] = { html: clean(e.html || ''), tags: [...new Set((Array.isArray(e.tags) ? e.tags : []).map(t => String(t).slice(0, 24)))] };
  const s = d?.settings;
  return { entries, backup: /^\d{4}-\d\d-\d\d$/.test(d?.backup) ? d.backup : null, settings: s && /^#[0-9a-f]{6}$/i.test(s.cover) && typeof s.font === 'string' ? { cover: s.cover, font: Object.values(FONTS).includes(s.font) ? s.font : 'Figtree', size: Math.min(29, Math.max(17, +s.size || 21)) } : null };
}

/* ---------- dates ---------- */
const keyOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = k => new Date(k + 'T12:00');
const today = () => keyOf(new Date());
const say = (k, o) => dateOf(k).toLocaleDateString('en-US', o);
const textOf = html => { const d = document.createElement('div'); d.innerHTML = html.replace(/<(div|p|br)/g, ' <$1'); return d.textContent.replace(/\s+/g, ' ').trim(); };

/* ---------- where the book is open ---------- */
let at = { day: today(), tag: null, page: 0 };      // tag: null = an entry, '' = contents, 'Love' = that tag
let now = today(), pages = 2, turning = null;
const flow = () => at.tag === null ? writing : list;
const colStep = () => book.clientWidth / pages;
const spreads = () => { const f = flow(), side = parseFloat(getComputedStyle(f).marginLeft); return Math.max(1, Math.ceil(Math.round((f.scrollWidth + 2 * side) / colStep()) / pages)); };
const days = () => [...new Set([...Object.keys(data.entries), now, at.day])].sort();
const allTags = () => { const seen = []; for (const k of Object.keys(data.entries).sort()) for (const t of data.entries[k].tags) if (!seen.includes(t)) seen.push(t); return seen; };
const colorOf = t => TAB_COLORS[Math.max(0, allTags().indexOf(t)) % TAB_COLORS.length];

function slide() {
  at.page = Math.min(at.page, spreads() - 1);
  flow().style.transform = at.page ? `translateX(${-at.page * book.clientWidth}px)` : '';
  corners();
}
function corners() {
  const ds = days(), i = ds.indexOf(at.day), entry = at.tag === null;
  $('.prev').disabled = at.page === 0 && (!entry || i === 0);
  $('.next').disabled = at.page >= spreads() - 1 && (!entry || i === ds.length - 1);
  $('.ribbon').disabled = entry && at.day === now;
}
function draw() {
  const entry = at.tag === null;
  body.classList.toggle('listing', !entry);
  $('.day').disabled = true; pick.hidden = !entry;
  marks.hidden = true;
  if (entry) {
    const e = data.entries[at.day];
    $('.day').textContent = say(at.day, { weekday: 'long' });
    $('.date').textContent = say(at.day, { month: 'long', day: 'numeric', year: 'numeric' });
    writing.innerHTML = e ? e.html : '';
    pick.max = now; pick.value = at.day;
    drawPrompt();
    empty();
    drawTags();
  } else drawList();
  drawTabs(); drawPast(); nudge();
  slide();
}
const empty = () => { $('.ask').hidden = !writing.toggleAttribute('data-empty', !writing.textContent && writing.querySelectorAll('div,br,p').length < 2) || at.day !== now; };
let asked = 0;
const drawPrompt = () => { writing.dataset.prompt = PROMPTS[(Math.round(dateOf(at.day) / 864e5) + asked) % PROMPTS.length]; };
$('.ask').onclick = () => { asked++; drawPrompt(); focusEnd(); };

/* Today's page points back to one earlier day: the same date in a past year, or else a month or a week ago. */
function drawPast() {
  const has = d => { const e = data.entries[keyOf(d)]; return e && textOf(e.html) ? keyOf(d) : null; };
  const back = (y, m, d) => { const x = dateOf(now), day = x.getDate(); x.setFullYear(x.getFullYear() - y, x.getMonth() - m, day - d); return !d && x.getDate() !== day ? null : has(x); };
  let day = null, label = '';
  for (let y = 1; y <= 60 && !day; y++) if (day = back(y, 0, 0)) label = y === 1 ? 'A year ago today' : `${y} years ago today`;
  if (!day && (day = back(0, 1, 0))) label = 'A month ago';
  if (!day && (day = back(0, 0, 7))) label = 'A week ago';
  const b = $('.ago');
  b.hidden = !day || at.day !== now;
  if (!day) return;
  b.textContent = `${label}: ${textOf(data.entries[day].html).slice(0, 120)}`;
  b.onclick = () => go({ day, tag: null, page: 0 });
}

function drawList() {
  const q = find.value.trim().toLowerCase();
  const keys = Object.keys(data.entries).sort().reverse().filter(k => {
    const e = data.entries[k];
    return (!at.tag || e.tags.includes(at.tag)) && (!q || textOf(e.html).toLowerCase().includes(q));
  });
  $('.day').textContent = at.tag || 'Contents';
  $('.date').textContent = keys.length === 1 ? '1 entry' : `${keys.length} entries`;
  list.replaceChildren();
  let month = '';
  for (const k of keys) {
    const m = say(k, { month: 'long', year: 'numeric' });
    if (m !== month) list.append(el('h3', { textContent: month = m }));
    let t = textOf(data.entries[k].html);
    const hit = q ? t.toLowerCase().indexOf(q) : -1;
    if (hit > 24) t = '…' + t.slice(hit - 16);
    list.append(el('button', { className: 'row', type: 'button', onclick: () => go({ day: k, tag: null, page: 0 }) },
      el('time', { textContent: say(k, { weekday: 'short', day: 'numeric' }) }), el('span', { textContent: t.slice(0, 160) || 'Tagged, nothing written' })));
  }
  if (!keys.length) list.textContent = q ? `Nothing here mentions “${find.value.trim()}”.` : 'Entries you write will be listed here.';
}
function drawTabs() {
  $('.tabs').replaceChildren(...['', ...allTags()].map(t => {
    const b = el('button', { type: 'button', textContent: t || 'Contents', title: t || 'Contents', onclick: () => go({ ...at, tag: t, page: 0 }) });
    b.style.setProperty('--c', t ? colorOf(t) : '#4a4038');
    if (at.tag === t) b.setAttribute('aria-current', 'page');
    return b;
  }));
  const n = Math.min(1, Object.keys(data.entries).length / 365);
  root.style.setProperty('--written', 2 + 7 * n); root.style.setProperty('--unwritten', 9 - 7 * n);
}
function drawTags() {
  const mine = data.entries[at.day]?.tags || [];
  $('.mine').replaceChildren(...mine.map(t => {
    const s = el('span', {}, el('button', { type: 'button', textContent: t, title: `Open ${t}`, onclick: () => go({ ...at, tag: t, page: 0 }) }),
      el('button', { type: 'button', className: 'drop', textContent: '×', ariaLabel: `Remove ${t}`, onclick: () => setTags(mine.filter(x => x !== t)) }));
    s.style.setProperty('--c', colorOf(t));
    return s;
  }));
}

/* ---------- turning pages ---------- */
function snapshot() {
  const c = $('.book > .spread').cloneNode(true);
  c.inert = true; c.querySelector('.writing').contentEditable = 'false';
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
function go(to) {
  if (to.tag === at.tag && (to.tag !== null || to.day === at.day) && to.page === at.page) return;
  const forward = to.tag !== at.tag ? to.tag === null : to.tag !== null ? to.page >= at.page : to.day > at.day || (to.day === at.day && to.page > at.page);
  if (to.tag !== at.tag) find.value = '';
  turn(forward, () => { at = to; draw(); });
  if (at.tag === null) focusEnd(); else document.activeElement?.blur();
}
function step(dir) {
  const p = at.page + dir;
  if (p >= 0 && p < spreads()) return turn(dir > 0, () => { at.page = p; slide(); });
  if (at.tag !== null) return;
  const ds = days(), day = ds[ds.indexOf(at.day) + dir];
  if (day) go({ day, tag: null, page: dir > 0 ? 0 : 1e6 });
}
function focusEnd() {
  writing.focus({ preventScroll: true });
  const r = document.createRange(); r.selectNodeContents(writing); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}

/* ---------- writing ---------- */
document.execCommand('defaultParagraphSeparator', false, 'div');
function keep(html, tags) {
  if (!tags.length && !textOf(html)) delete data.entries[at.day];
  else data.entries[at.day] = { html, tags };
  save(at.day);
}
writing.addEventListener('input', () => {
  empty();
  keep(writing.innerHTML, data.entries[at.day]?.tags || []);
  follow(); corners();
});
writing.addEventListener('paste', e => {
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
});
writing.addEventListener('drop', e => e.preventDefault());
writing.addEventListener('beforeinput', e => { if (/^format(?!Bold|Underline)/.test(e.inputType)) e.preventDefault(); });

/* Keep the page with the pen on it in view. */
function follow() {
  const s = getSelection();
  if (at.tag !== null || !s.rangeCount || !writing.contains(s.focusNode)) return;
  const r = document.createRange(); r.setStart(s.focusNode, s.focusOffset);
  let box = [...r.getClientRects()].pop();
  if (!box) { const n = s.focusNode.childNodes[s.focusOffset] || s.focusNode; if (n === writing) return; box = (n.nodeType === 1 ? n : n.parentNode).getBoundingClientRect(); }
  const p = at.page + Math.floor((box.left - book.getBoundingClientRect().left + 2) / book.clientWidth);
  if (p !== at.page && p >= 0) { at.page = p; slide(); }
}
document.addEventListener('selectionchange', () => {
  const s = getSelection(), on = s.rangeCount && !s.isCollapsed && writing.contains(s.anchorNode) && writing.contains(s.focusNode) && at.tag === null;
  if (document.activeElement === writing && s.isCollapsed) follow();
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
function setTags(tags) {
  keep(data.entries[at.day]?.html || writing.innerHTML, tags);
  drawTags(); drawTabs(); corners();
}
function addTag(name) {
  name = name.trim().replace(/\s+/g, ' ');
  if (!name) return;
  name = [...allTags(), ...FIRST_TAGS].find(t => t.toLowerCase() === name.toLowerCase()) || name[0].toUpperCase() + name.slice(1);
  const mine = data.entries[at.day]?.tags || [];
  if (!mine.includes(name)) setTags([...mine, name]);
  tagBox.value = ''; hint();
}
let picked = -1;
function hint() {
  const q = tagBox.value.trim().toLowerCase(), mine = data.entries[at.day]?.tags || [], known = allTags();
  const names = [...known, ...FIRST_TAGS.filter(t => !known.includes(t) && known.length < 4)].filter(t => !mine.includes(t) && t.toLowerCase().startsWith(q)).slice(0, 7);
  picked = -1;
  $('.hints').replaceChildren(...names.map(t => el('button', { type: 'button', tabIndex: -1, textContent: t, onmousedown: e => { e.preventDefault(); addTag(t); } })));
}
tagBox.addEventListener('focus', hint);
tagBox.addEventListener('input', hint);
tagBox.addEventListener('blur', () => { tagBox.value = ''; });
tagBox.addEventListener('keydown', e => {
  const hs = [...$('.hints').children];
  if (e.key === 'Enter') { e.preventDefault(); addTag(hs[picked]?.textContent || tagBox.value); }
  else if (e.key === 'Escape') { e.stopPropagation(); focusEnd(); }
  else if (/^Arrow(Up|Down)$/.test(e.key) && hs.length) {
    e.preventDefault(); picked = (picked + (e.key === 'ArrowDown' ? 1 : -1) + hs.length) % hs.length;
    hs.forEach((h, i) => h.classList.toggle('on', i === picked));
  }
});

/* ---------- moving around ---------- */
$('.prev').onclick = () => step(-1);
$('.next').onclick = () => step(1);
const goToday = () => { now = today(); go({ day: now, tag: null, page: at.day === now && at.tag === null ? at.page : 1e6 }); };
$('.ribbon').onclick = goToday;
pick.onchange = () => { if (pick.value && pick.value <= now) go({ day: pick.value, tag: null, page: 0 }); };
find.addEventListener('input', () => { at.page = 0; drawList(); slide(); });
addEventListener('keydown', e => {
  if (body.classList.contains('closed')) return;
  if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); step(e.key === 'PageUp' ? -1 : 1); }
  else if (e.key === 'Escape' && at.tag !== null) goToday();
  else if (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (at.tag === null) go({ ...at, tag: '', page: 0 }); find.focus(); }
});
/* Left open overnight, the book turns to the new day when you come back to it. */
addEventListener('focus', () => {
  if (today() === now) return;
  const wasToday = at.day === now && at.tag === null; now = today();
  if (wasToday) goToday(); else draw();
});

/* ---------- cover, writing style, size ---------- */
let look = data.settings || { cover: COVERS.Sage, font: 'Figtree', size: 21 };
async function style() {
  const fs = Math.round(look.size * (SCALE[look.font] || 1)), lh = Math.round(look.size * 1.52), set = (k, v) => root.style.setProperty(k, v);
  set('--cover', look.cover); set('--font', `"${look.font}"`); set('--fs', fs + 'px'); set('--lh', lh + 'px'); set('--k', Math.max(1, SCALE[look.font] || 1));
  await Promise.all([document.fonts.load(`400 ${fs}px "${look.font}"`), document.fonts.load(`700 ${fs}px "${look.font}"`)]);
  const c = document.createElement('canvas').getContext('2d'); c.font = `400 ${fs}px "${look.font}"`;
  const m = c.measureText('x'), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
  set('--rule', Math.round((lh - up - down) / 2 + up + fs * .16) + 'px');
  fit();
}
function fit() {
  pages = innerWidth < 900 ? 1 : 2;
  body.classList.toggle('single', pages === 1);
  const h = Math.min(innerHeight - 128, 940);
  const w = pages === 2 ? Math.min(innerWidth - 250, h * 1.5) : Math.min(innerWidth - 66, h * .8);
  const W = Math.floor(w / 2) * 2, H = Math.floor(Math.min(h, W / (pages === 2 ? 1.25 : .55))), lh = parseFloat(getComputedStyle(root).getPropertyValue('--lh'));
  const top = Math.round(Math.max(66 + lh, H * .17)), set = (k, v) => root.style.setProperty(k, v);
  set('--w', W + 'px'); set('--h', H + 'px'); set('--pages', pages); set('--top', top + 'px');
  set('--side', Math.round(W / pages * .105) + 'px'); set('--lines', Math.max(3, Math.floor((H - top - 62) / lh)));
  slide(); follow();
}
addEventListener('resize', fit);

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
function fillCard() {
  for (const r of card.querySelectorAll('[type=radio]')) r.checked = r.value === look[r.name];
  const own = !Object.values(COVERS).includes(look.cover);
  any.classList.toggle('on', own); any.style.setProperty('--c', look.cover); any.firstChild.value = look.cover;
  card.querySelector('[type=range]').value = look.size;
}
card.addEventListener('input', e => {
  const t = e.target;
  if (t.type === 'radio') look[t.name] = t.value; else if (t.type === 'color') look.cover = t.value; else if (t.type === 'range') look.size = +t.value; else return;
  if (data.settings) save('look');
  fillCard(); style();
});
card.addEventListener('submit', e => { e.preventDefault(); data.settings = look; save('look'); openBook(); });
function openBook() {
  body.classList.remove('closed', 'first');
  book.inert = false; card.inert = true; $('.desk').inert = false;
  if (at.tag === null) focusEnd();
}
function closeBook() {
  turning?.finish(); marks.hidden = true; $('.note').textContent = '';
  $('h2').textContent = data.settings ? 'Your journal' : 'Choose your journal';
  $('.lock').textContent = lock ? 'Remove the lock' : 'Add a lock'; $('.locknow').hidden = !lock;
  fillCard(); body.classList.add('closed');
  book.inert = true; card.inert = false; $('.desk').inert = true;
}
$('.close').onclick = () => { closeBook(); flush(); $('.open').focus({ focusVisible: false }); };

/* ---------- backups ---------- */
function alertNote(t) { if (!body.classList.contains('closed')) closeBook(); $('.note').textContent = t; }
async function backUp() {
  const text = await packed(1), name = `365Wins ${today()}.json`, downloads = await window.claude?.use('downloads');
  if (downloads) {
    try { await downloads.save({ filename: name, data: text }); }
    catch (e) { return e?.code === 'declined' ? undefined : alertNote('The backup could not be saved here. Try again from your web browser.'); }
  } else {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
  }
  data.backup = today(); save('look'); nudge();
  $('.note').textContent = lock ? 'Backup saved. It opens with your passphrase.' : 'Backup saved.';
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
      if (mine) merge(mine.entries);
      else ask({ title: 'Open this backup', why: 'Enter the passphrase the journal had when you saved it.', button: 'Restore', run: async p => {
        const got = await unseal(raw, await keyFrom(p, raw.salt, raw.rounds)).catch(() => null);
        if (!got) return WRONG;
        merge(got.entries);
      } });
    } else if (raw && raw.entries && typeof raw.entries === 'object') merge(tidy(raw).entries);
    else throw 0;
  } catch { $('.note').textContent = 'That file is not a 365Wins backup. Choose the .json file you saved earlier.'; }
  file.value = '';
};

function merge(got) {
  const fresh = Object.keys(got).filter(k => !data.entries[k]);
  for (const k of fresh) { data.entries[k] = got[k]; save(k); }
  draw();
  $('.note').textContent = fresh.length ? `Restored ${fresh.length === 1 ? '1 day' : fresh.length + ' days'}. Days already in this journal were left alone.` : 'Every day in that backup is already here.';
}

/* ---------- passphrase ---------- */
const WRONG = 'That passphrase does not match. Try again.', pass = $('.pass'), one = $('.one'), two = $('.two');
let asking = null;
function ask(o) {
  asking = o; pass.hidden = !o; card.hidden = !!o;
  if (!o) return;
  pass.querySelector('h2').textContent = o.title; $('.why').textContent = o.why || '';
  pass.querySelector('.open').textContent = o.button; $('.again').hidden = !o.fresh; $('.cancel').parentNode.hidden = !!o.must;
  one.autocomplete = o.fresh ? 'new-password' : 'current-password';
  one.value = two.value = $('.wrong').textContent = ''; one.focus();
}
$('.cancel').onclick = () => ask(null);
pass.addEventListener('submit', async e => {
  e.preventDefault();
  const o = asking, go = pass.querySelector('.open');
  if (go.disabled) return;
  if (o.fresh && one.value.length < 8) return void ($('.wrong').textContent = 'Use at least 8 characters. A few words together work well.');
  if (o.fresh && one.value !== two.value) return void ($('.wrong').textContent = 'The two passphrases are different. Type them again.');
  go.disabled = true;
  const wrong = await o.run(one.value).catch(err => { console.error(err); return 'That did not work. Try again.'; });
  go.disabled = false;
  if (wrong) { $('.wrong').textContent = wrong; one.select(); one.focus(); } else ask(null);
});
$('.lock').onclick = () => lock
  ? ask({ title: 'Remove the lock', why: 'Your journal will be stored on this computer without encryption.', button: 'Remove the lock', run: async p => {
    const old = lock;
    if (!await openLock(p)) return WRONG;
    if (!await relock(null)) { await relock(old); return 'Your journal could not be saved, so the lock is still on.'; }
    closeBook(); $('.note').textContent = 'The lock is off.';
  } })
  : ask({ title: 'Add a lock', why: 'Your entries will be encrypted. If you forget the passphrase, nobody can recover them, so write it down somewhere safe.', button: 'Lock my journal', fresh: true, run: async p => {
    if (!await relock(await newLock(p))) { await relock(null); return 'Your journal could not be saved, so no lock was added.'; }
    closeBook(); $('.note').textContent = 'Locked. It will ask for your passphrase when you open it, or after 5 minutes away. Backups you saved earlier are not encrypted.';
  } });
/* Rewrites every day with the new lock, or without one. Days say for themselves whether they are sealed, so a
   journal caught halfway still opens, and finishes the job then. */
function relock(l) {
  lock = l; changed.add('look');
  Object.keys(data.entries).forEach(k => changed.add(k));
  return flush();
}
/* Locking clears everything you wrote out of the page. */
async function lockNow() {
  if (!lock || !await flush()) return;
  turning?.finish(); marks.hidden = true;
  data = { settings: data.settings, entries: {}, backup: data.backup };
  lock = null; sealed = true; at = { day: today(), tag: null, page: 0 }; find.value = '';
  draw(); closeBook(); askToOpen();
}
$('.locknow').onclick = lockNow;
let touched = Date.now();
for (const t of ['keydown', 'pointerdown', 'pointermove', 'wheel']) addEventListener(t, () => { if (Date.now() - touched < 3e5) touched = Date.now(); }, { passive: true, capture: true });
setInterval(() => { if (lock && Date.now() - touched >= 3e5) lockNow(); }, 5000);

/* ---------- open ---------- */
async function readDays(l) {
  const entries = {};
  for (const [k, d] of Object.entries(docs)) {
    if (k === 'look' || d.gone) continue;
    entries[k] = d.body ? JSON.parse(await openText(d, l, k)) : d;
    if (l && !d.body) changed.add(k);
  }
  data.entries = tidy({ entries }).entries;
}
const start = () => { at.page = 1e6; draw(); openBook(); if (changed.size) flush(); };
const askToOpen = () => ask({ title: 'Your journal is locked', button: 'Open journal', must: true, run: async p => {
  const l = await openLock(p);
  if (!l) return WRONG;
  await readDays(l);
  lock = l; sealed = false; touched = Date.now();
  start();
} });
/* Pick up what you wrote on another computer when you come back to this one. */
addEventListener('focus', async () => {
  const day = at.day, d = sealed || changed.size ? null : await store.fresh(day).catch(() => null);
  if (!d || changed.has(day) || sealed || !!d.body !== !!lock) return;
  const e = d.gone ? null : tidy({ entries: { [day]: d.body ? JSON.parse(await openText(d, lock, day)) : d } }).entries[day];
  if (JSON.stringify(e || null) === JSON.stringify(data.entries[day] || null) || changed.has(day)) return;
  if (e) data.entries[day] = e; else delete data.entries[day];
  docs[day] = d;
  if (at.day === day && at.tag === null) { draw(); if (!body.classList.contains('closed')) focusEnd(); }
});

async function begin() {
  $('.away').hidden = true; card.hidden = true;
  const slow = setTimeout(() => { $('.waiting').hidden = false; }, 1200);
  try { docs = await store.load(); }
  catch (e) { console.error(e); $('.away').hidden = false; return; }
  finally { clearTimeout(slow); $('.waiting').hidden = true; }
  const l = docs.look; changed.clear();
  if (l) { data.settings = tidy({ settings: l }).settings; data.backup = tidy(l).backup; if (data.settings) look = data.settings; }
  sealed = !!l?.lock;
  if (!sealed) await readDays(null);
  body.classList.toggle('first', !data.settings);
  card.hidden = false; closeBook(); draw(); await style();
  if (sealed) askToOpen();
  requestAnimationFrame(() => requestAnimationFrame(() => { body.classList.remove('still'); if (data.settings && !sealed) start(); }));
}
$('.again-load').onclick = begin;

/* In the Claude desktop app this page can become an app of its own, with an icon to pin. */
(async () => {
  const desktop = await window.claude?.use('desktop');
  if (!desktop) return;
  if (desktop.app) {
    const c = el('canvas', { width: 256, height: 256 }), img = new Image();
    img.onload = () => { c.getContext('2d').drawImage(img, 0, 0, 256, 256); desktop.app.dock.setIcon(c.toDataURL('image/png')).catch(console.error); };
    img.src = 'assets/icon.png';
  }
  const b = $('.install');
  b.hidden = await desktop.install?.state() !== 'available';
  b.onclick = () => desktop.install.request().then(r => { if (r === 'installed') b.hidden = true; }, console.error);
})().catch(console.error);

style(); begin();
