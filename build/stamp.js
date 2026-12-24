// Lists every file in app/ with its checksum in app/version.json. The installed app compares this to know there is a new version.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const app = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app')), files = {};
const hash = d => crypto.createHash('sha256').update(d).digest('hex');
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const p = path.join(dir, f.name), name = path.relative(app, p).split(path.sep).join('/');
    if (f.isDirectory()) walk(p); else if (name !== 'version.json') files[name] = hash(fs.readFileSync(p));
  }
})(app);
fs.writeFileSync(path.join(app, 'version.json'), JSON.stringify({ version: hash(JSON.stringify(files)).slice(0, 12), files }, null, 1) + '\n');
