# 365Wins

A quiet daily journal for the desktop. It opens to today's page, ready to type.

- The first time it opens, you choose the cover color, writing style and text size. **Close journal** brings those choices back.
- Select text for bold and underline, or press Ctrl+B and Ctrl+U.
- Add tags at the foot of the page. Each tag gets a tab on the edge of the book that lists its entries. The entries stay where they are in the journal.
- Turn pages with the corners or Page Up and Page Down. The ribbon returns to today. Click the day's name to go to any past date.

Entries are stored only on your computer, in `%APPDATA%\365Wins\journal.json`, unencrypted. Uninstalling the app leaves that file in place.

## Develop

`npm install`, then `npm start`. `app/index.html` also runs on its own in a browser, where it saves to local storage.

`npm run installer` builds `dist/365Wins Setup.exe`. It needs [NSIS](https://nsis.sourceforge.io) on the path. The installer is not code signed.

Font licenses are in `app/assets/FONT-LICENSES.txt`.
