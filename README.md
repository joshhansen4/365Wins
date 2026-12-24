# 365Wins

A quiet daily journal for the desktop. It opens to today's page, ready to type.

- It opens on the closed journal. Click the cover, or press Enter, and you are on today's page. **Customize your journal** has the name, cover photo, cloth, writing style and text size.
- A journal holds 250 pages. Every day starts on the next free page, and pages are always the same size, so page numbers stay put. When a journal is full, it asks you to name the next one. Filled journals stay on the desk to read.
- Writing style and text size can change until page 20, then they are settled for that journal.
- **Contents** finds a day by date, tag, photo or word, and lists every entry with its page number.
- **Add photos** puts photos in an entry, from Google Photos or from this computer. Click one to see it large, put it on the cover or remove it.
- Select text for bold and underline, or press Ctrl+B and Ctrl+U.
- Add tags at the foot of the page. Each tag gets a tab on the edge of the book that lists its entries. The entries stay where they are in the journal.
- Turn pages with the corners or Page Up and Page Down. The ribbon returns to today. Click the date to go to any past day.
- Click the blank line at the top of an entry to title it. Titles are what **Contents** and tag pages list.
- Today's page can point back to a past entry: the same date in an earlier year, or a month or a week ago.

Entries are stored only on your computer, in `%APPDATA%\365Wins\journal.json`, with photos beside it in `photos`. They are readable unless you choose **Add a lock** under **Customize your journal**. The lock encrypts entries and photos with AES-256-GCM, using a key made from your passphrase (PBKDF2, 600,000 rounds). A forgotten passphrase cannot be recovered. The cover color, font and text size stay readable, so do backups you saved before adding the lock.

## Google Photos

The app uses the Google Photos Picker API with your own registration, so it only ever receives the photos you pick. In the Google Cloud console, create a Personal mode project with a **Desktop app** client, download its JSON file, and enable the **Google Photos Picker API**. The app asks for that file the first time you add a photo. The file and the sign-in are kept in `%APPDATA%\365Wins\google.bin`, encrypted by Windows. Never commit that file here.

## Backups

**Save a backup** writes one file with every journal and photo in it, encrypted if the journal is locked. **Restore a backup** only adds days that are missing. Uninstalling the app leaves that file in place.

## Updates

The app reads its pages (everything in `app/`) from this repository's default branch. It checks when it opens, when you return to it, and every hour. A new version opens the next time the app does, or straight away with **Show the new version**. If a version does not start within 15 seconds, the app goes back to the copy it was installed with. The app only downloads; it never sends anything from the journal.

To release a change: edit `app/`, run `npm run stamp`, then commit and push to the default branch. Without the stamp, nobody gets the change. Changes to `main.js`, `preload.js`, `google.js` or `updater.js` need a new installer.

## Develop

`npm install`, then `npm start`. `app/index.html` also runs on its own in a browser, where it saves to local storage.

`npm run installer` builds `dist/365Wins Setup.exe`. It needs [NSIS](https://nsis.sourceforge.io) on the path. The installer is not code signed.

Font licenses are in `app/assets/FONT-LICENSES.txt`.
