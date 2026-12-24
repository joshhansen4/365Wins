'use strict';
/* Where the journal is kept. Each day is its own document, so saving one day can never touch another.

   Every change goes first into "waiting" in this browser, and leaves it only once the online copy has confirmed
   it. A reload, a new version of the page or a lost connection therefore cannot drop words that were typed.
   (With ONLINE off, "waiting" is simply where the journal lives.)

   NEVER rename the paths, ids or fields below without converting what people have already saved. */
const ONLINE = true;
const WAITING = '365wins-waiting';

const store = (() => {
  let db = null, home = null, waiting = {}, years = new Set(), queue = Promise.resolve(), retry = 0;
  const listeners = new Set();
  const readWaiting = () => { try { return JSON.parse(localStorage.getItem(WAITING) || '{}') || {}; } catch { return {}; } };
  const keepWaiting = () => localStorage.setItem(WAITING, JSON.stringify(waiting));
  const newer = (a, b) => !b || (a?.t || 0) >= (b.t || 0);
  const pathOf = key => key === 'look' ? `${home}/look` : `${home}/y${key.slice(0, 4)}/days/${key}`;

  /* A first answer can come from a stale copy, so wait for the one the server confirms. */
  const confirmed = ref => new Promise((done, fail) => {
    const stop = () => { clearTimeout(timer); setTimeout(() => off?.()); };
    const timer = setTimeout(() => { stop(); fail(new Error('No answer from the online journal')); }, 20000);
    const off = ref.onSnapshot(s => { if (!s.metadata.fromCache) { stop(); done(s); } }, e => { stop(); fail(e); });
  });

  async function connect() {
    if (!ONLINE || db) return;
    const [d, u] = await Promise.all([window.claude?.use('db'), window.claude?.use('user')]);
    const id = await u?.id();
    if (!d || !id) throw new Error('The online journal is not available here');
    home = `data/users/${id}`; db = d;
  }

  /* Returns every document: { look, 'YYYY-MM-DD': … }. Throws rather than ever showing a half-loaded journal. */
  async function load() {
    waiting = readWaiting();
    const docs = {};
    await connect();
    if (db) {
      const look = await confirmed(db.doc(pathOf('look')));
      if (look.exists) docs.look = look.data();
      years = new Set(docs.look?.years || []);
      await Promise.all([...years].map(async y => {
        for (const d of (await confirmed(db.collection(`${home}/y${y}/days`))).docs) docs[d.id] = d.data();
      }));
    }
    for (const [k, v] of Object.entries(waiting)) if (newer(v, docs[k])) docs[k] = v; else delete waiting[k];
    send().catch(() => {});
    return docs;
  }

  /* Resolves once the change is safe in this browser. Going online happens behind it. */
  function put(changes) {
    for (const [k, v] of Object.entries(changes)) waiting[k] = { ...v, t: Math.max(Date.now(), (waiting[k]?.t || 0) + 1) };
    let kept = true;
    try { keepWaiting(); } catch { kept = false; }
    const sent = send();
    sent.catch(() => {});
    if (!kept) return db ? sent : Promise.reject(new Error('This browser is not keeping data'));
    return Promise.resolve();
  }

  function send() {
    if (!db) return Promise.resolve();
    clearTimeout(retry);
    return queue = queue.catch(() => {}).then(async () => {
      try {
        /* "look" says how to open the days: write it before the days when a lock goes on, and after them when it comes off. */
        const next = () => { const ks = Object.keys(waiting); return waiting.look && (waiting.look.lock || ks.length === 1) ? 'look' : ks.find(k => k !== 'look'); };
        for (let k; k = next();) {
          const v = waiting[k], y = k.slice(0, 4);
          if (k !== 'look' && !years.has(y)) {
            const look = (await confirmed(db.doc(pathOf('look')))).data() || {};
            const all = [...new Set([...(look.years || []), ...years, y])].sort();
            await db.doc(pathOf('look')).set({ ...look, years: all });
            years = new Set(all);
          }
          await db.doc(pathOf(k)).set(k === 'look' ? { ...v, years: [...years].sort() } : v);
          if (waiting[k] === v) delete waiting[k];
          try { keepWaiting(); } catch { /* it is online already */ }
        }
        listeners.forEach(f => f(true));
      } catch (e) {
        console.error(e);
        listeners.forEach(f => f(false));
        retry = setTimeout(() => send().catch(() => {}), 8000);
        throw e;
      }
    });
  }

  /* The newest copy of one day, in case it was written on another computer. */
  async function fresh(key) {
    if (!db || waiting[key]) return null;
    const s = await confirmed(db.doc(pathOf(key)));
    return s.exists && !waiting[key] ? s.data() : null;
  }
  return { load, put, fresh, onSync: f => listeners.add(f) };
})();
