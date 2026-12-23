# 365Wins

A quiet daily journal on the web. It opens to today's page, ready to type.

It runs as a private page in Juice's Claude account. To change it, edit the files in `web/` and publish them to the same page. Entries are stored apart from the page, so a new version never replaces them.

## Files

- `web/index.html`, `web/journal.css`, `web/journal.js`: the journal.
- `web/store.js`: where entries are kept. Read the notes at the top before changing it.
- `test/`: checks to run before publishing, with `node test/journal.test.js`. They need Playwright.

## How entries are kept

Each day is a separate document. A change is written to the browser first and removed from there once the online copy confirms it. The lock encrypts each day with AES-256-GCM, using a key made from the passphrase (PBKDF2, 600,000 rounds). Dates, cover, font and size stay readable. A forgotten passphrase cannot be recovered.

## Coming from the desktop app

In the desktop app choose **Close journal**, then **Save a backup**. In the web version choose **Close journal**, then **Restore a backup**. The desktop app's code is in the git history, up to commit `6f13524`.

Font licenses are in `web/assets/FONT-LICENSES.txt`.
