// Uses the journal the way a person would, against a stand-in for the online store. Run: node test/journal.test.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const root = path.join(__dirname, '..', 'web'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'journal-'));
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', jpg: 'image/jpeg', png: 'image/png', woff2: 'font/woff2' };
let failed = 0, port;
const ok = (what, v) => { if (!v) failed++; console.log(v ? 'ok  ' : 'FAIL', what); };
const wait = ms => new Promise(r => setTimeout(r, ms));

/* One browser profile, with the online store on or off. "server" outlives the page, like the real one. */
async function visitor(browser, { online, server = {}, state }) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, storageState: state });
  const net = { up: true, writes: 0 };
  await ctx.exposeFunction('srvGet', (p, many) => { if (!net.up) return 'down'; return many ? Object.entries(server).filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, v]) => [k.split('/').pop(), v]) : server[p] || null; });
  await ctx.exposeFunction('srvSet', (p, v) => { if (!net.up) return false; net.writes++; server[p] = v; return true; });
  await ctx.addInitScript(on => {
    if (!on) return;
    const snap = (id, d) => ({ id, exists: !!d, data: () => d || undefined, metadata: { fromCache: false } });
    const doc = p => ({ set: async v => { if (p.split('/').length % 2) throw new TypeError(p); if (!await srvSet(p, JSON.parse(JSON.stringify(v)))) throw { code: 'unavailable' }; },
      onSnapshot: (f, e) => { srvGet(p, false).then(d => d === 'down' ? e({ code: 'unavailable' }) : f(snap(p, d))); return () => {}; } });
    const collection = p => ({ onSnapshot: (f, e) => { if (p.split('/').length % 2 === 0) throw new TypeError(p); srvGet(p, true).then(d => d === 'down' ? e({ code: 'unavailable' }) : f({ docs: d.map(([k, v]) => snap(k, v)), metadata: { fromCache: false } })); return () => {}; } });
    window.claude = { use: async n => ({ db: { doc, collection }, user: { id: async () => 'u1' } })[n] || null };
  }, online);
  const p = await ctx.newPage();
  p.on('pageerror', e => { failed++; console.log('FAIL page error:', e.message); });
  if (online) await p.route('**/store.js', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'store.js'), 'utf8').replace('const ONLINE = false', 'const ONLINE = true') }));
  await p.goto(`http://127.0.0.1:${port}/`); await wait(500);
  return { p, ctx, net, server };
}
const opened = async p => { await p.waitForSelector('body:not(.closed)'); await wait(1300); };
const text = p => p.textContent('.writing');
const passphrase = async (p, w, twice) => { await p.fill('.one', w); if (twice) await p.fill('.two', w); await p.keyboard.press('Enter'); };

async function writing(b) {
  const { p } = await visitor(b, { online: false });
  ok('first open shows setup, and can restore a backup', await p.locator('.first').count() === 1 && await p.isVisible('.restore') && !await p.isVisible('.save'));
  await p.click('[title=Clay]'); await p.click('text=Book'); await p.fill('.card [type=range]', '23'); await p.click('.open'); await opened(p);
  for (let i = 0; i < 9; i++) { await p.keyboard.insertText('The light on the canyon was gold for about ten minutes and I stopped the car. '.repeat(5)); await p.keyboard.press('Enter'); }
  await wait(200); const g = await p.evaluate(() => at.page); ok('long text moves on to a later page', g > 0);
  await p.keyboard.press('PageUp'); await wait(900); ok('Page Up goes back one', await p.evaluate(() => at.page) === g - 1);
  await p.keyboard.press('Control+a'); await p.keyboard.press('Control+u'); ok('underline', await p.locator('.writing u').count() > 0);
  await p.keyboard.press('Control+b'); ok('bold', await p.locator('.writing b').count() > 0);
  await p.click('.tag'); await p.keyboard.type('road trip'); await p.keyboard.press('Enter');
  await p.evaluate(() => { for (let i = 1; i < 75; i++) { const x = dateOf(now); x.setDate(x.getDate() - i); const k = keyOf(x); data.entries[k] = { html: `<div>Entry ${i} about the ${['garden', 'kids', 'work'][i % 3]}</div>`, tags: i % 4 ? [] : ['Spirit'] }; save(k); } });
  await wait(500); await p.reload(); await opened(p);
  ok('text, tag and look survive a reload', await p.evaluate(() => data.entries[now].tags[0] === 'Road trip' && look.font === 'Source Serif' && look.size === 23 && Object.keys(data.entries).length === 75));
  await p.click('.tabs button:has-text("Spirit")'); await wait(900); ok('a tag lists only its entries', await p.locator('.row').count() === 18);
  await p.keyboard.press('Control+f'); await p.click('.tabs button:first-child'); await wait(900); await p.fill('.find', 'garden'); ok('word search', await p.locator('.row').count() === 24);
  await p.click('.row >> nth=2'); await wait(900); ok('a row opens that day', await p.evaluate(() => at.tag === null && at.day < now));
  await p.click('.ribbon'); await wait(900); ok('the ribbon returns to today', await p.evaluate(() => at.day === now));
  ok('a week or month ago is offered', /^A (week|month) ago: Entry/.test(await p.textContent('.ago'))); ok('backup is suggested after two weeks', await p.isVisible('.nudge'));
  await p.evaluate(() => { const x = dateOf(now); x.setDate(x.getDate() - 5); pick.value = keyOf(x); pick.dispatchEvent(new Event('change')); }); await wait(900); ok('the date picker turns to a day', (await text(p)).startsWith('Entry 5'));
  await p.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', '<img src=x onerror=alert(1)>'); focusEnd(); writing.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  ok('pasting is plain text', !await p.locator('.writing img').count() && (await text(p)).includes('<img'));
  await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await wait(500); await p.reload(); await opened(p); ok('an emptied day stays gone', await p.evaluate(() => Object.keys(data.entries).length) === 74);
}
async function locking(b) {
  const { p, server, net, ctx } = await visitor(b, { online: true });
  await p.click('.open'); await opened(p); await p.keyboard.type('river fog');
  await p.evaluate(() => { for (const [n, t] of [[7, 'the shelf'], [400, 'long ago']]) { const x = dateOf(now); x.setDate(x.getDate() - n); data.entries[keyOf(x)] = { html: t, tags: [] }; save(keyOf(x)); } });
  await wait(700); ok('days are stored online, across years', Object.keys(server).length === 4 && server['data/users/u1/look'].years.length === 2);
  ok('nothing is left waiting', await p.evaluate(() => localStorage['365wins-waiting']) === '{}');
  let [d] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => backUp())]); await d.saveAs(tmp + '/plain.json');
  await p.click('.close'); await wait(1300); await p.click('.lock'); await passphrase(p, 'short', true); ok('a short passphrase is refused', (await p.textContent('.wrong')).includes('8'));
  await passphrase(p, 'river fog morning', true); await p.waitForSelector('.pass', { state: 'hidden' }); await wait(500);
  ok('no readable words online once locked', !/river|shelf|long ago/.test(JSON.stringify(server)) && !/river|shelf/.test(await p.evaluate(() => localStorage['365wins-waiting'])));
  [d] = await Promise.all([p.waitForEvent('download'), p.click('.save')]); await d.saveAs(tmp + '/sealed.json'); ok('backup is sealed too', !/river|shelf/.test(fs.readFileSync(tmp + '/sealed.json', 'utf8')));
  await p.click('.locknow'); await p.waitForSelector('.pass'); ok('locking clears the page', !/river|shelf/.test(await p.content()));
  await passphrase(p, 'wrong words'); await p.waitForFunction(() => document.querySelector('.wrong').textContent); ok('a wrong passphrase is refused', await text(p) === '');
  await passphrase(p, 'river fog morning'); await opened(p); ok('the right one opens it', await text(p) === 'river fog' && await p.evaluate(() => Object.keys(data.entries).length) === 3);
  await p.keyboard.type(' again'); await wait(600); await p.evaluate(() => { touched -= 4e5; }); await wait(5600); ok('it locks after five minutes away', await p.isVisible('.pass'));
  await p.reload(); await wait(500); await passphrase(p, 'river fog morning'); await opened(p); ok('words written before locking are kept', await text(p) === 'river fog again');
  await p.click('.close'); await wait(1300); await p.click('.lock'); await passphrase(p, 'river fog morning'); await p.waitForSelector('.pass', { state: 'hidden' }); await wait(500); ok('the lock comes off', JSON.stringify(server).includes('the shelf') && !server['data/users/u1/look'].lock);
  for (const [f, sealed] of [['plain', false], ['sealed', true]]) {
    const { p: q } = await visitor(b, { online: true });
    await q.setInputFiles('[type=file]', `${tmp}/${f}.json`);
    if (sealed) { await q.waitForSelector('.pass'); await passphrase(q, 'river fog morning'); await q.waitForSelector('.pass', { state: 'hidden' }); }
    await wait(300); ok(`a ${f} backup restores into a new journal`, (await q.textContent('.note')).startsWith('Restored 3 days'));
  }
}
async function safety(b) {
  const one = await visitor(b, { online: false });
  await one.p.click('.open'); await opened(one.p); await one.p.keyboard.type('before going online'); await wait(500);
  const server = {}, up = await visitor(b, { online: true, server, state: await one.ctx.storageState() });
  await opened(up.p); await wait(300); ok('entries kept in the browser move online', await text(up.p) === 'before going online' && JSON.stringify(server).includes('before going online'));
  up.net.up = false; await up.p.keyboard.type(', offline words'); await wait(700); ok('being offline says so', await up.p.isVisible('.trouble'));
  await up.p.reload(); await wait(900); ok('no blank journal while offline', await up.p.isVisible('.away') && await up.p.locator('.closed').count() === 1);
  up.net.up = true; await up.p.click('.again-load'); await opened(up.p); await wait(300); ok('offline words come back and are sent', await text(up.p) === 'before going online, offline words' && JSON.stringify(server).includes('offline words'));
  await up.p.keyboard.type('!'); await wait(270); await up.p.reload(); await opened(up.p); ok('a sudden new version keeps the last words', (await text(up.p)).endsWith('words!'));
  const two = await visitor(b, { online: true, server }); await opened(two.p); await two.p.keyboard.type(' From the laptop.'); await wait(700);
  await up.p.evaluate(() => dispatchEvent(new Event('focus'))); await wait(400); ok('words from another computer appear', (await text(up.p)).endsWith('From the laptop.'));
  const n = up.net.writes; await wait(1000); ok('nothing is written when nothing changes', up.net.writes === n);
}
(async () => {
  const web = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[f.split('.').pop()] || 'text/plain' }); r.end(d); }); }).listen(0, '127.0.0.1');
  await new Promise(r => web.on('listening', r)); port = web.address().port;
  const b = await chromium.launch();
  await Promise.all([writing, locking, safety].map(f => f(b).catch(e => { failed++; console.log('FAIL', f.name, e.message); })));
  await b.close(); web.close(); fs.rmSync(tmp, { recursive: true });
  console.log(failed ? `${failed} failed` : 'All passed'); process.exit(failed ? 1 : 0);
})();
