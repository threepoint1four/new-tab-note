// Loads the note, saves every change, and keeps other open tabs up to date.
import { createEditor } from './editor.js';
import { History } from './history.js';

const note = document.getElementById('note');
const store = chrome.storage.local;
const me = crypto.randomUUID();
let history = new History({ text: '', at: null });
let text = '';
let ready = false;
let unsaved = false;
let changes = 0;
let timer;

const editor = createEditor(note, ownStep => {
  const snap = editor.snapshot();
  if (snap.text === text) return;
  history.record(snap, ownStep, Date.now());
  save(snap.text);
});

// The text is written at once, on every change. The undo steps follow shortly after.
async function save(next) {
  text = next;
  const change = ++changes;
  unsaved = true;
  clearTimeout(timer);
  timer = setTimeout(saveHistory, 250);
  const record = { note: { text, by: me } };
  try {
    await store.set(record);
  } catch {
    // Most likely out of room, and the note matters more than its undo steps.
    try {
      await store.remove('history');
      await store.set({ note: { text, by: me } });
    } catch { return; }
  }
  if (change === changes) unsaved = false;
}
function saveHistory() {
  clearTimeout(timer);
  timer = null;
  store.set({ history: { ...history.saved(), by: me } }).catch(() => {});
}

function take(saved, steps) {
  text = saved?.text ?? '';
  history = new History({ text, at: null }, steps?.undo, steps?.redo);
  editor.show({ text, at: null }, false);
}
async function load() {
  const before = changes;
  const got = await store.get(['note', 'history']);
  if (changes !== before) return;
  if (!ready || (got.note?.text ?? '') !== text) take(got.note, got.history);
}

store.onChanged.addListener(change => {
  if (!ready) return;
  const saved = change.note?.newValue;
  if (saved && saved.by !== me && saved.text !== text) take(saved);
  const steps = change.history?.newValue;
  if (steps && steps.by !== me) history = new History({ text, at: null }, steps.undo, steps.redo);
});

function step(snap) {
  if (!snap) return;
  editor.show(snap, true);
  save(snap.text);
}
addEventListener('keydown', e => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || !ready) return;
  const key = e.key.toLowerCase();
  const redo = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey);
  if (key !== 'z' && !redo) return;
  e.preventDefault();
  step(redo ? history.redo() : history.undo());
});
// Undo and Redo from Chrome's Edit menu.
note.addEventListener('beforeinput', e => {
  if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return;
  e.preventDefault();
  step(e.inputType === 'historyUndo' ? history.undo() : history.redo());
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (timer) saveHistory(); } else if (ready) load();
});
addEventListener('pagehide', () => { if (timer) saveHistory(); });
// Chrome asks before closing the tab if the latest text could not be saved.
addEventListener('beforeunload', e => { if (unsaved) e.preventDefault(); });

// Chrome tints its own new tab icon to suit light or dark, but not an extension's.
const dark = matchMedia('(prefers-color-scheme: dark)');
const tint = () => { document.querySelector('link[rel=icon]').href = dark.matches ? 'icon-dark.png' : 'icon-light.png'; };
dark.addEventListener('change', tint);
tint();

await load();
ready = true;
note.contentEditable = 'true';
