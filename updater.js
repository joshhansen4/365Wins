/* Keeps the journal's pages (everything in app/) in step with GitHub, so a change reaches this computer by itself.
   The copy that came with the installer is never touched: it is what opens if a downloaded version does not start.
   Nothing about the journal is ever sent. The only requests are for the files listed in app/version.json. */
const { app, net } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SOURCE = process.env.JOURNAL_SOURCE || 'https://raw.githubusercontent.com/joshhansen4/365Wins/HEAD/app/';
const bundled = path.join(__dirname, 'app');
const live = () => path.join(app.getPath('userData'), 'live');
const stateFile = () => path.join(live(), 'state.json');
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const state = () => readJson(stateFile()) || {};
function setState(change) {
  fs.mkdirSync(live(), { recursive: true });
  fs.writeFileSync(stateFile() + '.new', JSON.stringify({ ...state(), ...change }));
  fs.renameSync(stateFile() + '.new', stateFile());
}
const versionOf = dir => readJson(path.join(dir, 'version.json'))?.version;
const whole = dir => Object.keys(readJson(path.join(dir, 'version.json'))?.files || {}).every(f => fs.existsSync(path.join(dir, f)));

/* The folder to open: the newest download that is whole and has not failed, or the installed copy. */
function folder() {
  const { current, failed } = state();
  if (!current || current === failed || !/^\w+$/.test(current)) return bundled;
  const dir = path.join(live(), current);
  return versionOf(dir) === current && whole(dir) ? dir : bundled;
}
const failed = dir => { if (dir !== bundled) setState({ failed: path.basename(dir), current: null }); };

async function get(name) {
  const r = await net.fetch(SOURCE + name, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/* Downloads a newer version if there is one. Resolves true when it is ready to open. */
async function check(showing) {
  const text = await get('version.json'), next = JSON.parse(text);
  if (!/^\w+$/.test(next.version) || next.version === state().failed) return false;
  if (next.version === versionOf(showing)) return false;
  if (next.version === versionOf(bundled)) { setState({ current: null }); return true; }
  const dir = path.join(live(), next.version), part = dir + '.part';
  if (versionOf(dir) !== next.version || !whole(dir)) {
    fs.rmSync(part, { recursive: true, force: true });
    for (const [name, sum] of Object.entries(next.files)) {
      if (!/^[\w-]+(\.[\w-]+)*(\/[\w-]+(\.[\w-]+)*)*$/.test(name)) throw new Error(`Unexpected file name: ${name}`);
      const have = path.join(showing, name);
      let data = fs.existsSync(have) ? fs.readFileSync(have) : null;
      if (!data || hash(data) !== sum) data = await get(name);
      if (hash(data) !== sum) throw new Error(`${name} does not match its version yet`);
      fs.mkdirSync(path.dirname(path.join(part, name)), { recursive: true });
      fs.writeFileSync(path.join(part, name), data);
    }
    fs.writeFileSync(path.join(part, 'version.json'), text);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(part, dir);
  }
  setState({ current: next.version });
  return true;
}
/* Once a version has started properly, older downloads can go. */
function started(dir) {
  const { current } = state();
  for (const f of fs.existsSync(live()) ? fs.readdirSync(live(), { withFileTypes: true }) : [])
    if (f.isDirectory() && f.name !== path.basename(dir) && f.name !== current) fs.rmSync(path.join(live(), f.name), { recursive: true, force: true });
}
module.exports = { folder, failed, check, started };
