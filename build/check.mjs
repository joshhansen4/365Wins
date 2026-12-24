// First run: set up, write, reopen, then take a good update and refuse a broken one. With "again" (after a reinstall): the words survived, then lock, reopen and unlock.
import { execSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFile, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const wait = ms => new Promise(r => setTimeout(r, ms));
async function open() {
  const app = spawn(process.argv[2], ['--remote-debugging-port=9333'], { stdio: 'ignore', env: { ...process.env, JOURNAL_SOURCE: 'http://127.0.0.1:9444/', JOURNAL_GOOGLE: 'http://127.0.0.1:9445' } });
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await wait(500);
    page = await fetch('http://127.0.0.1:9333/json').then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null);
  }
  if (!page) throw new Error('The app window did not open');
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let id = 0;
  await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  ws.onmessage = m => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
  const send = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const run = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  await wait(2500);
  return { send, run, close: async () => { const gone = new Promise(r => app.on('exit', r)); 
    // Close it the way a person or the installer would, so the app gets its chance to save.
    if (process.platform === 'win32') execSync('taskkill /IM "365Wins.exe"', { stdio: 'ignore' }); else app.kill('SIGTERM');
    await gone; await wait(1000); } };
}
const words = 'Written on Windows', written = `document.querySelector('.closed') ? 'closed' : document.querySelector(\`.writing[data-day="\${now}"]\`)?.textContent`;
const dir = process.env.APPDATA ? process.env.APPDATA + '/365Wins/' : process.argv[process.argv[3] === 'again' ? 4 : 3];
const enter = async a => { for (let i = 0; i < 20 && !await a.run(`!document.querySelector('.stage').inert`); i++) await wait(300);
  await a.run(`document.querySelector('.begin').click()`); await wait(1500); };
const must = (ok, what) => { if (!ok) throw new Error(what); console.log('ok', what); };
/* A stand-in for GitHub, serving a copy of app/ that the checks can change. */
const site = mkdtempSync(tmpdir() + '/site-');
cpSync(new URL('../app', import.meta.url), site, { recursive: true });
createServer((q, r) => readFile(site + q.url, (e, d) => { r.writeHead(e ? 404 : 200); r.end(d); })).listen(9444, '127.0.0.1');
/* A stand-in for Google: it signs in, "picks" two photos and a video at once, and refuses anything unsigned. */
const google = { challenge: '', picked: false, signIns: 0, ended: 0 };
createServer((q, r) => {
  const u = new URL(q.url, 'http://127.0.0.1:9445'), base = 'http://127.0.0.1:9445';
  const json = (o, code = 200) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
  let sent = ''; q.on('data', d => { sent += d; }).on('end', () => {
    if (u.pathname === '/auth') { google.signIns++; google.challenge = u.searchParams.get('code_challenge'); r.writeHead(302, { Location: `${u.searchParams.get('redirect_uri')}/?code=yes&state=${u.searchParams.get('state')}` }); return r.end(); }
    if (u.pathname === '/token') {
      const f = new URLSearchParams(sent), good = f.get('client_id') === 'test.apps' && (f.get('refresh_token') === 'again' || createHash('sha256').update(f.get('code_verifier') || '').digest('base64url') === google.challenge);
      return good ? json({ access_token: 'pass', refresh_token: 'again' }) : json({ error: 'invalid_grant' }, 400);
    }
    if (u.pathname === '/pick') { google.picked = true; return r.end('picked'); }
    if (q.headers.authorization !== 'Bearer pass') return json({}, 401);
    if (q.method === 'DELETE') { google.ended++; return json({}); }
    if (u.pathname.startsWith('/v1/sessions')) { if (q.method === 'POST') google.picked = false; return json({ id: 's1', pickerUri: base + '/pick', mediaItemsSet: google.picked, pollingConfig: { pollInterval: '0.2s' } }); }
    if (u.pathname === '/v1/mediaItems') return json({ mediaItems: ['image/jpeg', 'video/mp4', 'image/jpeg'].map((mimeType, i) => ({ id: 'm' + i, mediaFile: { mimeType, baseUrl: `${base}/p${i}` } })) });
    if (u.pathname.endsWith('=w1600-h1600')) return r.end(readFileSync(new URL('../app/assets/desk.jpg', import.meta.url)));
    json({}, 404);
  });
}).listen(9445, '127.0.0.1');
const photoFiles = () => existsSync(dir + 'photos') ? readdirSync(dir + 'photos').map(f => readFileSync(dir + 'photos/' + f)) : [];
const inEntry = `[...document.querySelectorAll('.writing img')].filter(i => i.naturalWidth).length`;
const release = (file, change) => {
  writeFileSync(`${site}/${file}`, change(readFileSync(`${site}/${file}`, 'utf8')));
  execSync(`node "${fileURLToPath(new URL('stamp.js', import.meta.url))}" "${site}"`);
};
const offered = async a => { for (let i = 0; i < 20; i++) { if (await a.run(`!document.querySelector('.fresh').hidden`)) return true; await wait(500); } return false; };
let a = await open();
if (process.argv[3] !== 'again') {
  must(await a.run(`document.body.classList.contains('closed') && document.querySelector('.naming').offsetHeight > 0 && !document.querySelector('.custom').offsetHeight`), 'it opens on a closed journal to name, with no style options');
  await a.send('Input.insertText', { text: 'Test journal' }); await enter(a);
  await a.send('Input.insertText', { text: 'New here' }); await wait(50);
  await a.close(); a = await open();
  must(await a.run(`document.querySelector('.front .name').textContent`) === 'Test journal', 'the name is on the cover');
  await enter(a); must(await a.run(written) === 'New here', 'and the first words are inside');
  const day = await a.run('now'); await a.close();
  writeFileSync(dir + 'journal.json', JSON.stringify({ settings: { cover: '#a2604d', font: 'Source Serif', size: 23 }, entries: { '2025-03-02': { html: 'Before <b>1.3</b>', tags: ['Love'] }, [day]: { html: '', tags: ['Spirit'] } }, backup: null }));
  a = await open(); await enter(a);
  must(await a.run(`data.journals.length === 1 && cur().cover === '#a2604d' && data.entries['2025-03-02'].html === 'Before <b>1.3</b>' && document.querySelector('.folio.left').textContent + document.querySelector('.folio.right').textContent`) === '2', 'a journal from version 1.2 opens whole, as journal one');
  await a.send('Input.insertText', { text: words }); await wait(50);
  await a.close(); a = await open(); await enter(a);
  must(await a.run(written) === words, 'words are there after reopening');
  await a.run(`document.querySelector(\`.writing[data-day="\${now}"]\`).closest('.entry').querySelector('.headline').focus()`);
  await a.send('Input.insertText', { text: 'A good day' });
  must(await a.run(`data.entries[now].title + document.querySelectorAll('.day')[document.querySelectorAll('.day').length - 1].textContent`) === 'A good day' + await a.run(`dateOf(now).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })`), 'an entry takes a title, over its date');
  must(!await a.run(`desk.google.setup('{"web":{}}')`) && await a.run(`desk.google.setup('{"installed":{"client_id":"test.apps","client_secret":"x"}}')`), 'only the right Google file is accepted');
  await a.run(`document.querySelector(\`.writing[data-day="\${now}"]\`).closest('.entry').querySelector('.add').click()`);
  for (let i = 0; i < 40 && await a.run(inEntry) !== 2; i++) await wait(500);
  must(await a.run(inEntry) === 2 && !await a.run(`sheet.open`), 'photos picked in Google Photos land in the entry');
  await a.run(`mode('custom'); document.querySelector('.choose').click()`);
  for (let i = 0; i < 40 && !await a.run(`cur().photo`); i++) await wait(500); await wait(500);
  must(google.signIns === 1 && google.ended === 2 && await a.run(`document.querySelector('.front .plate').naturalWidth > 0`), 'a cover photo comes without signing in again');
  must(photoFiles().length === 3 && !readFileSync(dir + 'google.bin', 'utf8').includes(process.platform === 'win32' ? 'again' : '\0'), 'photos are files, and the sign-in is encrypted on Windows');
  await a.close(); a = await open(); await enter(a); must(await a.run(written) === words && await a.run(inEntry) === 2 && photoFiles().length === 3, 'photos are still there after reopening');
  must(!await a.run(`!document.querySelector('.fresh').hidden`), 'no update is offered when nothing changed');
  await a.close();
  release('index.html', t => t.replace('Close journal', 'Shut journal'));
  a = await open(); must(await offered(a), 'a new version is offered');
  await a.run(`document.querySelector('.fresh').click()`); await wait(3500); await enter(a);
  const label = `document.querySelector('.close').textContent`;
  must(await a.run(label) === 'Shut journal' && await a.run(written) === words, 'it opens at once, with the words kept');
  release('index.html', t => t.replace('Shut journal', 'Put away'));
  await a.close(); a = await open(); must(await offered(a), 'the next version downloads by itself');
  await a.close(); a = await open(); await enter(a); must(await a.run(label) === 'Put away' && await a.run(written) === words, 'and opens the next time');
  release('journal.js', () => 'throw new Error("broken")');
  await a.close(); a = await open(); must(await offered(a), 'a broken version arrives');
  await a.close(); a = await open(); must(!await a.run(`document.querySelector('.front .name').textContent`), 'and does not start');
  await wait(16000); await enter(a); must(await a.run(written) === words && await a.run(label) === 'Close journal', 'so the installed version opens, with the words kept');
} else {
  await enter(a); must(await a.run(written) === words && await a.run(inEntry) === 2 && await a.run(`data.entries[now].title`) === 'A good day', 'title, words and photos survive an update');
  await a.run(`document.querySelector('.close').click(); document.querySelector('.customize').click(); document.querySelector('.lock').click();
    document.querySelector('.one').value = document.querySelector('.two').value = 'river fog morning'; document.querySelector('.pass').requestSubmit()`);
  await wait(3000); await a.close();
  must(readdirSync(dir).filter(f => f.startsWith('journal')).every(f => !readFileSync(dir + f, 'utf8').includes(words)), 'no readable words on disk once locked');
  must(photoFiles().length === 3 && photoFiles().every(b => b.subarray(0, 4).toString() === '365S'), 'and no readable photos');
  a = await open();
  must(await a.run(`document.querySelector('.front .name').textContent + Object.keys(data.entries).length`) === '365Wins0', 'locked journal shows nothing');
  const unlock = p => a.run(`document.querySelector('.one').value = '${p}'; document.querySelector('.pass').requestSubmit()`);
  await unlock('wrong words here'); await wait(2000);
  must(await a.run(written) === 'closed', 'wrong passphrase is refused');
  await unlock('river fog morning'); await wait(3000);
  must(await a.run(written) === words && await a.run(inEntry) === 2, 'right passphrase opens it, photos too');
}
writeFileSync('check.png', Buffer.from((await a.send('Page.captureScreenshot')).data, 'base64'));
await a.close();
process.exit(0);
