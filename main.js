const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const google = require('./google');
const updater = require('./updater');

app.setAppUserModelId('com.365wins.journal');
if (!app.requestSingleInstanceLock()) app.quit();

/* The journal is one JSON file. Each save writes a new file, then swaps it in,
   and a copy from the last time it opened cleanly is kept beside it. */
const file = path.join(app.getPath('userData'), 'journal.json');
const read = f => { const s = fs.readFileSync(f, 'utf8'); JSON.parse(s); return s; };
let whole = false;   // the journal itself opened, not an older copy of it
function load() {
  whole = false;
  if (!fs.existsSync(file) && !fs.existsSync(file + '.bak')) return null;
  try { const text = read(file); fs.copyFileSync(file, file + '.bak'); whole = true; return text; } catch {
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.damaged-${Date.now()}`);
    try { return read(file + '.bak'); } catch { return null; }
  }
}
function save(text) {
  JSON.parse(text);
  const fd = fs.openSync(file + '.new', 'w');
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(file + '.new', file);
  /* When the lock is added or removed, the copy follows, so no readable entries are left behind. */
  const sealed = f => { try { return !!JSON.parse(fs.readFileSync(f, 'utf8')).sealed; } catch { return null; } };
  const locked = !!JSON.parse(text).sealed;
  if (fs.existsSync(file + '.bak') && sealed(file + '.bak') !== locked) fs.copyFileSync(file, file + '.bak');
  if (locked) for (const f of fs.readdirSync(path.dirname(file))) {
    if (f.startsWith('journal.json.damaged-') && !sealed(path.join(path.dirname(file), f))) fs.rmSync(path.join(path.dirname(file), f));
  }
}
ipcMain.on('load', e => { e.returnValue = load(); });
ipcMain.handle('save', (e, text) => save(text));
ipcMain.handle('backup', async (e, text, name) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), path.basename(name)), filters: [{ name: '365Wins backup', extensions: ['json'] }] });
  if (canceled || !filePath) return false;
  await fs.promises.writeFile(filePath, text);
  return true;
});

/* Photos are separate files beside the journal. The pages encrypt them before they get here when there is a lock. */
const shelf = path.join(app.getPath('userData'), 'photos');
const photo = id => { if (!/^[a-z0-9]{20}$/.test(id)) throw new Error('Not a photo'); return path.join(shelf, id); };
const photos = () => { try { return fs.readdirSync(shelf).filter(f => /^[a-z0-9]{20}$/.test(f)); } catch { return []; } };
ipcMain.handle('photo-list', photos);
ipcMain.handle('photo-read', (e, id) => fs.promises.readFile(photo(id)).catch(() => null));
ipcMain.handle('photo-write', async (e, id, bytes) => {
  const to = photo(id);
  await fs.promises.mkdir(shelf, { recursive: true });
  const f = await fs.promises.open(to + '.new', 'w');
  try { await f.writeFile(bytes); await f.sync(); } finally { await f.close(); }
  await fs.promises.rename(to + '.new', to);
});
/* When the journal opens, photos that were taken out of it are deleted. Never when it had to open from an older copy. */
ipcMain.handle('photo-keep', (e, ids) => { if (whole) for (const id of photos()) if (!ids.includes(id)) fs.rmSync(photo(id), { force: true }); });
ipcMain.handle('google-ready', google.ready);
ipcMain.handle('google-setup', (e, text) => google.setup(text));
ipcMain.handle('google-pick', async (e, max) => { const got = await google.pick(max); if (!win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); } return got; });
ipcMain.on('google-cancel', google.cancel);

let win;
function open() {
  win = new BrowserWindow({
    width: 1340, height: 860, minWidth: 420, minHeight: 560, show: false, title: '365Wins',
    backgroundColor: '#cdc5ba', titleBarStyle: 'hidden',
    titleBarOverlay: { color: 'rgba(0,0,0,0)', symbolColor: '#3b3630', height: 34 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
  });
  win.once('ready-to-show', () => win.show());
  /* Wait for the last words to be saved. If saving fails, stay open once so the message can be read. */
  let leaving = false;
  win.on('close', e => {
    if (leaving) return;
    e.preventDefault(); leaving = true;
    win.webContents.send('closing');
    setTimeout(() => { if (leaving && !win.isDestroyed()) win.destroy(); }, 4000).unref();
  });
  ipcMain.on('closed', (e, saved) => { if (saved) win.destroy(); else { leaving = false; win.warned ? win.destroy() : win.warned = true; } });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('context-menu', (e, p) => {
    const items = p.dictionarySuggestions.map(w => ({ label: w, click: () => win.webContents.replaceMisspelling(w) }));
    if (p.misspelledWord) items.push({ label: 'Add to dictionary', click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
    if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' });
    else if (p.selectionText) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
  show(updater.folder());
  win.on('focus', () => look(60e3));
  setInterval(() => look(0), 36e5).unref();
}

/* Open one version of the pages. If it has not started within 15 seconds, go back to the installed one. */
let showing, waiting, looked = 0, ready = false, busy = false;
function show(dir) {
  showing = dir; ready = false;
  clearTimeout(waiting);
  waiting = setTimeout(() => { if (!win.isDestroyed() && dir === showing) { updater.failed(dir); show(updater.folder()); } }, 15000);
  win.loadFile(path.join(dir, 'index.html')).catch(console.error);
}
ipcMain.on('started', () => {
  clearTimeout(waiting);
  if (!busy) try { updater.started(showing); }   // tidying up must not touch a download in progress
  catch (e) { console.error(e); }
  look(0);
});
async function look(gap) {
  if (busy || Date.now() - looked < gap) return;   // two downloads at once would trip over each other
  busy = true; looked = Date.now();
  try { ready = await updater.check(showing) || ready; } catch (e) { console.error('No update:', e.message); }
  busy = false;
  if (ready && !win.isDestroyed()) win.webContents.send('update');
}
ipcMain.on('update', () => show(updater.folder()));
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
Menu.setApplicationMenu(null);
app.whenReady().then(open);
