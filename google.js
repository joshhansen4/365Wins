/* Google Photos, through Google's own picker: the journal only ever receives the photos chosen there.
   The registration file and the sign-in stay on this computer, encrypted by Windows. */
const { app, net, safeStorage, shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const TEST = process.env.JOURNAL_GOOGLE;   // the checks stand in for Google with a small local server
const AUTH = TEST ? TEST + '/auth' : 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = TEST ? TEST + '/token' : 'https://oauth2.googleapis.com/token';
const PICKER = TEST ? TEST + '/v1' : 'https://photospicker.googleapis.com/v1';
const SCOPE = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
const PAGE = text => `<!doctype html><meta charset="utf-8"><title>365Wins</title><body style="font:20px/1.5 system-ui;display:grid;place-items:center;height:90vh;margin:0 24px;background:#f6f3ee;color:#1b1a17"><p>${text}</p>`;

const file = () => path.join(app.getPath('userData'), 'google.bin');
function read() {
  try {
    const raw = fs.readFileSync(file());
    return JSON.parse(raw[0] === 123 ? raw.toString() : safeStorage.decryptString(raw));
  } catch { return null; }
}
function write(state) {
  const text = JSON.stringify(state);
  fs.writeFileSync(file(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : text);
}
const ready = () => !!read()?.id;
function setup(text) {
  let c; try { c = JSON.parse(text).installed; } catch {}
  if (!c || typeof c.client_id !== 'string' || !/^[\w.-]+$/.test(c.client_id)) return false;
  write({ id: c.client_id, secret: String(c.client_secret || '') });
  return true;
}

class Told extends Error {}   // an error whose words are meant for the person
const pause = (ms, signal) => new Promise((ok, no) => {
  const t = setTimeout(ok, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true });
});
async function visit(url) {
  if (TEST) return void net.fetch(url).catch(() => {});
  const u = new URL(url);
  if (u.protocol !== 'https:' || !/(^|\.)google\.com$/.test(u.hostname)) throw new Error('Unexpected address');
  await shell.openExternal(url);
}

async function token(fields, signal) {
  const { id, secret } = read();
  const r = await net.fetch(TOKEN, { method: 'POST', signal, body: new URLSearchParams({ client_id: id, client_secret: secret, ...fields }) });
  const got = await r.json().catch(() => ({}));
  if (r.ok) return got;
  if (got.error === 'invalid_client') { fs.rmSync(file(), { force: true }); throw new Told('Google no longer recognizes that registration file. Try again and choose a new one.'); }
  throw Object.assign(new Error(got.error || String(r.status)), { code: got.error });
}
async function call(way, url, access, signal, body) {
  const r = await net.fetch(url, { method: way, signal, headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' }, body });
  const got = await r.json().catch(() => ({}));
  if (r.ok) return got;
  const why = JSON.stringify(got);
  if (/SERVICE_DISABLED|has not been used/.test(why)) throw new Told('Google Photos Picker API is not turned on for your Google project yet. Turn it on, wait a few minutes, then try again.');
  if (/FAILED_PRECONDITION/.test(why)) throw new Told('That Google account has no Google Photos library.');
  if (r.status === 401 || /SCOPE/.test(why)) { const { id, secret } = read(); write({ id, secret }); throw new Told('Google needs you to sign in again. Try once more, and allow access to photos when it asks.'); }
  throw new Error(`${r.status} ${why.slice(0, 300)}`);
}

const session = (access, max, signal) => call('POST', PICKER + '/sessions', access, signal, JSON.stringify({ pickingConfig: { maxItemCount: String(max) } }));
const picker = s => s.pickerUri + (TEST ? '' : '/autoclose');

/* First time only: sign in through the browser, which then goes straight on to the photos. */
function signIn(max, signal) {
  const verifier = crypto.randomBytes(48).toString('base64url'), state = crypto.randomBytes(16).toString('base64url');
  return new Promise((ok, no) => {
    const server = http.createServer(async (q, a) => {
      const u = new URL(q.url, 'http://127.0.0.1');
      if (u.pathname !== '/' || u.searchParams.get('state') !== state) { a.writeHead(404); return a.end(); }
      const done = (text, err) => { a.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); a.end(PAGE(text)); no(err); };
      try {
        const code = u.searchParams.get('code');
        if (!code) return done('Nothing was connected. You can close this tab.', new Told('Google Photos was not connected.'));
        const got = await token({ code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: back }, signal);
        if (got.refresh_token) write({ ...read(), refresh: got.refresh_token });
        const s = await session(got.access_token, max, signal);
        a.writeHead(302, { Location: picker(s) }); a.end();
        ok({ access: got.access_token, s });
      } catch (e) { done('That did not work. Go back to your journal to see why.', e); } finally { server.close(); }
    });
    let back;
    server.on('error', no);
    signal.addEventListener('abort', () => { server.close(); no(signal.reason); }, { once: true });
    server.listen(0, '127.0.0.1', () => {
      back = `http://127.0.0.1:${server.address().port}`;
      visit(AUTH + '?' + new URLSearchParams({ client_id: read().id, redirect_uri: back, response_type: 'code', scope: SCOPE, state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })).catch(no);
    });
  });
}

async function choose(max, signal) {
  let access, s;
  const { refresh } = read();
  if (refresh) try { access = (await token({ refresh_token: refresh, grant_type: 'refresh_token' }, signal)).access_token; } catch (e) { if (e.code !== 'invalid_grant') throw e; }
  if (access) { s = await session(access, max, signal); await visit(picker(s)); }
  else ({ access, s } = await signIn(max, signal));
  const end = () => net.fetch(`${PICKER}/sessions/${s.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${access}` } }).catch(() => {});
  try {
    while (!s.mediaItemsSet) {
      await pause(Math.min(10, Math.max(TEST ? .1 : 1, parseFloat(s.pollingConfig?.pollInterval) || 3)) * 1000, signal);
      s = await call('GET', `${PICKER}/sessions/${s.id}`, access, signal);
    }
    const items = [];
    for (let next = ''; next !== undefined;) {
      const got = await call('GET', `${PICKER}/mediaItems?sessionId=${encodeURIComponent(s.id)}&pageSize=100${next && '&pageToken=' + encodeURIComponent(next)}`, access, signal);
      items.push(...got.mediaItems || []); next = got.nextPageToken || undefined;
    }
    const photos = items.filter(i => /^image\//.test(i.mediaFile?.mimeType)).slice(0, max), got = [];
    for (const i of photos) {
      const r = await net.fetch(i.mediaFile.baseUrl + '=w1600-h1600', { headers: { Authorization: `Bearer ${access}` }, signal });
      if (!r.ok) throw new Error(`photo ${r.status}`);
      got.push(new Uint8Array(await r.arrayBuffer()));
    }
    return { photos: got, videos: items.length - items.filter(i => /^image\//.test(i.mediaFile?.mimeType)).length };
  } finally { end(); }
}

/* One pick at a time. Resolves with the photos, or { error } in words for the person, or null if it was cancelled. */
let going = null;
const cancel = () => { going?.abort('cancelled'); going = null; };
async function pick(max) {
  cancel();
  const mine = going = new AbortController(), late = setTimeout(() => mine.abort('late'), 20 * 6e4);
  try { return await choose(Math.min(20, Math.max(1, max | 0)), mine.signal); } catch (e) {
    if (mine.signal.aborted) return mine.signal.reason === 'late' ? { error: 'Google Photos waited 20 minutes and then stopped. Try again when you are ready.' } : null;
    console.error('Google Photos:', e.message);
    return { error: e instanceof Told ? e.message : 'Google Photos could not be reached. Check your internet connection, then try again.' };
  } finally { clearTimeout(late); if (going === mine) going = null; }
}
module.exports = { ready, setup, pick, cancel };
