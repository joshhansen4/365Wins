// Opens the installed app, sets it up, writes, closes it, and checks the words are there on reopening.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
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
  return { send, run, close: async () => { const gone = new Promise(r => app.on('exit', r)); run('window.close()'); await gone; await wait(1000); } };
}
const words = 'Written on Windows';
let a = await open();
if (!await a.run(`document.body.classList.contains('first')`)) throw new Error('Setup did not show on first open');
await a.run(`document.querySelector('.open').click()`); await wait(1500);
await a.send('Input.insertText', { text: words }); await wait(200);
await a.close();
a = await open();
const got = await a.run(`document.querySelector('.writing').textContent`);
writeFileSync('check.png', Buffer.from((await a.send('Page.captureScreenshot')).data, 'base64'));
await a.close();
if (got !== words) throw new Error(`Expected "${words}", found "${got}"`);
console.log('Installed, opened, wrote, reopened: words kept');
process.exit(0);
