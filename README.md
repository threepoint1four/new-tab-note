# New Tab Note

A Chrome extension that puts one quiet, dark note on every new tab. No buttons, menus, account or server.

| Type | Get |
| --- | --- |
| `- ` | a bullet |
| `[] ` | a checkbox |
| `# ` | a heading |
| `**word**` or Cmd/Ctrl+B | bold |
| a web address | a link |
| Tab / Shift+Tab | move a bullet or checkbox in or out a level |
| Cmd/Ctrl+Z | undo, even after closing the tab |

Click anywhere on the page to start writing. Every change is saved as you type, in that Chrome only: there is no
sync or backup, and removing the extension deletes the note.

## Install

1. Download this repo and put the `new-tab-note` folder somewhere it can stay.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `new-tab-note` folder.

To update, replace the folder's files and click the reload arrow on the extension. The note is kept.

## Tests

    node --test tests/*.test.mjs

There is nothing to install. The browser tests drive Google Chrome on macOS with a temporary profile.

## License

[MIT](LICENSE), except the tab icon. That is Google Chrome's own new tab icon, recoloured; Chrome and its logo are
trademarks of Google LLC.
