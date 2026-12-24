# 365Wins

A quiet daily journal for the desktop. It opens to today's page, ready to type.

- The first time it opens, you choose the cover color, writing style and text size. **Close journal** brings those choices back.
- Select text for bold and underline, or press Ctrl+B and Ctrl+U.
- Add tags at the foot of the page. Each tag gets a tab on the edge of the book that lists its entries. The entries stay where they are in the journal.
- Turn pages with the corners or Page Up and Page Down. The ribbon returns to today. Click the day's name to go to any past date.

- Today's page can point back to a past entry: the same date in an earlier year, or a month or a week ago.

Entries are stored only on your computer, in `%APPDATA%\365Wins\journal.json`. They are readable unless you choose **Add a lock** on the **Close journal** screen. The lock encrypts them with AES-256-GCM, using a key made from your passphrase (PBKDF2, 600,000 rounds). A forgotten passphrase cannot be recovered. The cover color, font and text size stay readable, so do backups you saved before adding the lock.

**Save a backup** writes one file you choose, encrypted if the journal is locked. **Restore a backup** only adds days that are missing. Uninstalling the app leaves that file in place.

## Updates

The app reads its pages (everything in `app/`) from this repository's default branch. It checks when it opens, when you return to it, and every hour. A new version opens the next time the app does, or straight away with **Show the new version**. If a version does not start within 15 seconds, the app goes back to the copy it was installed with. The app only downloads; it never sends anything from the journal.

To release a change: edit `app/`, run `npm run stamp`, then commit and push to the default branch. Without the stamp, nobody gets the change. Changes to `main.js`, `preload.js` or `updater.js` need a new installer.

## Develop

`npm install`, then `npm start`. `app/index.html` also runs on its own in a browser, where it saves to local storage.

`npm run installer` builds `dist/365Wins Setup.exe`. It needs [NSIS](https://nsis.sourceforge.io) on the path. The installer is not code signed.

Font licenses are in `app/assets/FONT-LICENSES.txt`.
