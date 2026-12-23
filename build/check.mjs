// First run: set up, write, reopen. With "again" (after a reinstall): the words survived, then lock, reopen and unlock.
import { execSync, spawn } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const wait = ms => new Promise(r => setTimeout(r, ms));
async function open() {
  const app = spawn(process.argv[2], ['--remote-debugging-port=9333'], { stdio: 'ignore' });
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
  const run = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  await wait(2500);
  return { send, run, close: async () => { const gone = new Promise(r => app.on('exit', r)); 
    // Close it the way a person or the installer would, so the app gets its chance to save.
    if (process.platform === 'win32') execSync('taskkill /IM "365Wins.exe"', { stdio: 'ignore' }); else app.kill('SIGTERM');
    await gone; await wait(1000); } };
}
const words = 'Written on Windows', written = `document.querySelector('.writing').textContent`;
const must = (ok, what) => { if (!ok) throw new Error(what); console.log('ok', what); };
let a = await open();
if (process.argv[3] !== 'again') {
  must(await a.run(`document.body.classList.contains('first')`), 'setup shows on first open');
  await a.run(`document.querySelector('.open').click()`); await wait(1500);
  await a.send('Input.insertText', { text: words }); await wait(50);
  await a.close(); a = await open();
  must(await a.run(written) === words, 'words are there after reopening');
} else {
  must(await a.run(written) === words, 'words survive an update');
  await a.run(`document.querySelector('.close').click(); document.querySelector('.lock').click();
    document.querySelector('.one').value = document.querySelector('.two').value = 'river fog morning'; document.querySelector('.pass').requestSubmit()`);
  await wait(3000); await a.close();
  const dir = process.env.APPDATA ? process.env.APPDATA + '/365Wins/' : process.argv[4];
  must(readdirSync(dir).filter(f => f.startsWith('journal')).every(f => !readFileSync(dir + f, 'utf8').includes(words)), 'no readable words on disk once locked');
  a = await open();
  must(await a.run(written) === '', 'locked journal shows nothing');
  const unlock = p => a.run(`document.querySelector('.one').value = '${p}'; document.querySelector('.pass').requestSubmit()`);
  await unlock('wrong words here'); await wait(2000);
  must(await a.run(written) === '', 'wrong passphrase is refused');
  await unlock('river fog morning'); await wait(3000);
  must(await a.run(written) === words, 'right passphrase opens it');
}
writeFileSync('check.png', Buffer.from((await a.send('Page.captureScreenshot')).data, 'base64'));
await a.close();
process.exit(0);
