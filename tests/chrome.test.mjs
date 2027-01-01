import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { launch, wait } from './chrome.mjs';

const FOLDER = new URL('../new-tab-note', import.meta.url).pathname.replaceAll('%20', ' ');
let chrome, t;
before(async () => { chrome = await launch(FOLDER); });
after(() => chrome.quit());
beforeEach(async () => { t = await chrome.newTab(); await t.clear(); });
afterEach(async () => { await t.close(); });
const shows = async (want, tab = t) => assert.deepEqual(await tab.lines(), want);

test('typing each format', async () => {
  await t.type('# Week'); await t.enter();
  await t.type('[] eggs'); await t.enter();
  await t.type('**oat** milk'); await t.enter(2);
  await t.type('see https://x.co/a. ok');
  await shows(['h|Week', 'todo|eggs', 'todo|<b>oat</b> milk', '|see <a>https://x.co/a</a>. ok']);
  assert.equal(await t.stored(), '# Week\n- [ ] eggs\n- [ ] **oat** milk\nsee https://x.co/a. ok');
});
test('an address is left alone while it is being typed, then links', async () => {
  await t.type('https://x.co'); await shows(['|https://x.co']);
  await t.enter(); await shows(['|<a>https://x.co</a>', '|']);
});
test('typing at the end of a link carries on the address', async () => {
  await t.paste('https://x.co/a'); await shows(['|<a>https://x.co/a</a>']);
  await t.type('bc '); await shows(['|<a>https://x.co/abc</a> ']);
  assert.equal(await t.run(`document.querySelector('a').href`), 'https://x.co/abc');
});
test('Cmd+B makes bold that is kept, and typing after it goes plain', async () => {
  await t.type('a '); await t.bold(); await t.type('two words'); await t.bold(); await t.type(' b');
  assert.equal(await t.stored(), 'a **two words** b');
  await shows(['|a <b>two words</b> b']);
});
test('Enter in the middle, at the start and inside bold', async () => {
  await t.type('[] abcd'); await t.left(2); await t.enter();
  await shows(['todo|ab', 'todo|cd']);
  await t.enter(); await shows(['todo|ab', 'todo|', 'todo|cd']);
  await t.clear(); await t.type('**abcd**'); await t.left(3); await t.enter();
  const all = (await t.lines()).join('\n').replaceAll(/<\/?b>|\|/g, '');
  assert.equal(all.replace('\n', ''), 'abcd');
  assert.equal((await t.lines()).length, 2);
});
test('Backspace: unstyle first, then join lines', async () => {
  await t.type('one'); await t.enter(); await t.type('[] two'); await t.home();
  await t.backspace(1); await shows(['|one', '|two']);
  await t.backspace(1); await shows(['|onetwo']);
  await t.type('X'); await shows(['|oneXtwo']);
});
test('a line looks the same now as it will after reopening', async () => {
  await t.type('a[] b'); await t.home(); await t.key('ArrowRight', { commands: ['moveRight'] }); await t.enter();
  const now = await t.lines(); await t.close(); t = await chrome.newTab();
  assert.deepEqual(now, ['|a', 'todo|b']); await shows(now);
});
test('Backspace after bold removes a letter first time', async () => {
  await t.type('**ab**'); await t.backspace(1); await shows(['|<b>a</b>']);
});
test('deleting across lines leaves clean lines', async () => {
  await t.type('# Head'); await t.enter(); await t.type('body text'); await t.home();
  await t.key('ArrowUp', { mods: ['shift'], commands: ['moveUpAndModifySelection'] });
  await t.backspace(1); await t.type('Z');
  assert.equal((await t.lines()).length, 1);
  assert.equal(await t.run(`document.querySelectorAll('#note span, #note font, #note [style]').length`), 0);
});
test('ticking a box, by mouse and by Cmd+Enter', async () => {
  await t.type('[] eggs');
  const b = await t.box('.todo');
  await t.click(b.x - 23, b.y + 14); await shows(['todo done|eggs']);
  assert.equal(await t.stored(), '- [x] eggs');
  await t.key('Enter', { mods: ['cmd'] }); await shows(['todo|eggs']);
});
test('clicking a link opens it in a new tab and leaves the note be', async () => {
  await t.type('http://127.0.0.1:9/x '); const b = await t.box('a');
  const had = (await chrome.pages()).length;
  await t.click(b.x + 20, b.y + b.h / 2); await wait(400);
  const now = await chrome.pages();
  assert.equal(now.length, had + 1);
  const opened = now.find(p => p.url.includes('127.0.0.1'));
  assert.ok(opened); await chrome.send('Target.closeTarget', { targetId: opened.targetId });
});
test('clicking a blank part of the page starts writing at the end', async () => {
  await t.type('abc'); await t.home(); await t.click(1200, 600); await t.type('d'); await shows(['|abcd']);
});
test('pasting lines keeps ticks; HTML is only ever text', async () => {
  await t.paste('- [x] a\n- [ ] b\n<img src=x onerror="window.hacked=1">');
  assert.equal(await t.run(`document.querySelectorAll('#note img').length`), 0);
  assert.equal(await t.run('window.hacked === undefined'), true);
  assert.equal(await t.stored(), '- [x] a\n- [ ] b\n<img src=x onerror="window.hacked=1">');
  assert.deepEqual((await t.lines()).slice(0, 2), ['todo done|a', 'todo|b']);
});
test('cut and paste inside the note keeps formatting', async () => {
  const note = '# Head\n- [x] **a** b\n- [ ] c';
  await t.paste(note); await t.selectAll();
  const got = await t.run(`(()=>{const d=new DataTransfer();const e=new ClipboardEvent('cut',{clipboardData:d,bubbles:true,cancelable:true});
    document.activeElement.dispatchEvent(e); window.d=d; return d.getData('text/plain')})()`);
  assert.equal(got, 'Head\na b\nc');
  await shows(['|']);
  await t.run(`document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:window.d,bubbles:true,cancelable:true}))`);
  assert.equal(await t.stored(), note);
});
test('odd text stays as typed', async () => {
  for (const s of ['**********', '2 ** 3 ** 4', '<b>hi</b> &amp;', 'a  b   c ']) {
    await t.clear(); await t.type(s); assert.equal(await t.stored(), s);
  }
});
test('typing bold next to stray stars or other bold keeps every letter in order', async () => {
  await t.type('**b c** '); await t.left(1); await t.type('**b c** ');
  const letters = async () => (await t.stored()).replaceAll('*', '').replace(/\s+/g, ' ').trim();
  assert.equal(await letters(), 'b cb c');
  await t.clear(); await t.type('old **bold**'); await t.home(); await t.type('**new** ');
  await shows(['|<b>new</b> old <b>bold</b>']);
  await t.clear(); await t.paste('- https://x.co/a '); await t.selectAll(); await t.bold(); await t.home(); await t.type('**b c** ');
  assert.equal(await letters(), '- b c https://x.co/a');
});
test('bold that starts with a space shows no stars', async () => {
  await t.type('a b'); await t.left(1);
  await t.key('ArrowLeft', { mods: ['shift'], commands: ['moveLeftAndModifySelection'] });
  await t.key('ArrowRight', { mods: ['shift'], commands: ['moveToEndOfLineAndModifySelection'] });
  await t.home(); await t.key('ArrowRight', { commands: ['moveRight'] });
  await t.key('ArrowRight', { mods: ['shift'], commands: ['moveRightAndModifySelection'], times: 2 });
  await t.bold(); await shows(['|a <b>b</b>']);
});
test('undo and redo, including clearing everything', async () => {
  await t.type('[] one'); await wait(800); await t.enter(); await t.type('two'); await wait(800);
  await t.selectAll(); await t.backspace(1); await shows(['|']);
  await t.undo(1); await shows(['todo|one', 'todo|two']);
  await t.undo(1); await shows(['todo|one', 'todo|']);
  await t.type('x'); await shows(['todo|one', 'todo|x']);
  await t.undo(1); await t.redo(1); await shows(['todo|one', 'todo|x']);
});
test('a new tab shows the note, leaves the cursor in the address bar, and can still undo', async () => {
  await t.type('first'); await wait(800); await t.selectAll(); await t.backspace(1); await t.type('second'); await wait(500);
  await t.close(); t = await chrome.newTab();
  await shows(['|second']);
  assert.equal(await t.run('document.activeElement === document.body'), true);
  await t.click(1200, 600); await t.undo(1); await shows(['|first']);
  await t.redo(1); await shows(['|second']);
});
test('closing the tab right after typing loses nothing', async () => {
  await t.type('last words'); await t.close(); t = await chrome.newTab(); await shows(['|last words']);
});
test('an older tab follows the newer one and never writes old text back', async () => {
  await t.type('shared'); const b = await chrome.newTab();
  await b.click(1200, 600); await b.type(' more'); await wait(200);
  await shows(['|shared more']);
  await t.click(1200, 600); await t.type('!'); await wait(200);
  await shows(['|shared more!'], b);
  assert.equal(await t.stored(), 'shared more!');
  await b.click(1200, 600); await wait(400); await b.undo(1); await wait(200);
  await shows(await b.lines());
  await b.close();
});
test('fast typing is never overwritten by its own saves', async () => {
  const s = 'the quick brown fox jumps over the lazy dog '.repeat(5);
  await t.type(s); await wait(300); assert.equal(await t.stored(), s);
  assert.equal((await t.lines())[0], '|' + s);
});
test('a very long note is still saved', async () => {
  const s = ('word '.repeat(19) + 'end\n').repeat(2000);
  await t.paste(s); await t.type('tail'); await wait(500);
  assert.equal(await t.stored(), s + 'tail');
});
test('a dash makes a list; Tab and Shift+Tab move between levels', async () => {
  await t.type('- one'); await shows(['bullet|one']);
  await t.enter(); await t.type('two'); await t.tab(1); await t.type('!');
  await shows(['bullet|one', 'bullet 1|two!']);
  await t.enter(); await t.tab(1); await t.type('three'); await t.enter(); await t.untab(1); await t.type('four');
  await shows(['bullet|one', 'bullet 1|two!', 'bullet 2|three', 'bullet 1|four']);
  assert.equal(await t.stored(), '- one\n  - two!\n    - three\n  - four');
  const [a, b] = [await t.box('#note > :nth-child(1)'), await t.box('#note > :nth-child(2)')];
  assert.ok(b.x > a.x + 20);
  await t.undo(1); await t.untab(5); await wait(100); await t.close(); t = await chrome.newTab();
  assert.equal((await t.lines()).length, 4);
});
test('Enter on an empty point steps out, then leaves the list', async () => {
  await t.type('- a'); await t.enter(); await t.tab(1); await t.enter(); await shows(['bullet|a', 'bullet|']);
  await t.enter(); await t.type('plain'); await shows(['bullet|a', '|plain']);
});
test('Backspace at the start of a point steps out, then unstyles', async () => {
  await t.type('- a'); await t.tab(2); await t.home();
  await t.backspace(1); await shows(['bullet 1|a']); await t.backspace(1); await shows(['bullet|a']);
  await t.backspace(1); await shows(['|a']);
});
test('a dash then a box makes a checkbox, which can be a subpoint and still ticks', async () => {
  await t.type('- [ ] a'); await t.enter(); await t.tab(1); await t.type('b'); await shows(['todo|a', 'todo 1|b']);
  const b = await t.box('#note > :nth-child(2)'); await t.click(b.x - 23, b.y + 14);
  await shows(['todo|a', 'todo done 1|b']);
});
test('Tab moves every selected point, and one undo puts them back', async () => {
  await t.paste('- a\n- b\n- c'); await t.selectAll(); await t.tab(1);
  await shows(['bullet 1|a', 'bullet 1|b', 'bullet 1|c']);
  await t.tab(20); await t.untab(20); await shows(['bullet|a', 'bullet|b', 'bullet|c']);
  await t.clear(); await t.paste('- a\n- b'); await t.selectAll(); await t.tab(1); await t.undo(1); await shows(['bullet|a', 'bullet|b']);
});
test('Tab on a plain line does nothing and keeps you in the note', async () => {
  await t.type('ab'); await t.tab(1); await t.type('c'); await shows(['|abc']);
});
test('copying a list elsewhere keeps its dashes', async () => {
  await t.paste('- a\n  - **b**'); await t.selectAll();
  assert.equal(await t.run(`(()=>{const d=new DataTransfer();document.activeElement.dispatchEvent(new ClipboardEvent('copy',{clipboardData:d,bubbles:true,cancelable:true}));return d.getData('text/plain')})()`), '- a\n  - b');
});
test('the browser tab looks like Chrome\'s own New Tab, in light and dark', async () => {
  assert.equal(await t.run('document.title'), 'New Tab');
  const look = async scheme => {
    await t.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] }); await wait(100);
    return t.run(`(async()=>{const l=document.querySelectorAll('link[rel=icon]');const i=new Image();i.src=l[0].href;await i.decode();
      const c=new OffscreenCanvas(64,64).getContext('2d');c.drawImage(i,0,0);const p=c.getImageData(0,0,64,64).data;
      let n=0,g=0;for(let k=0;k<p.length;k+=4)if(p[k+3]===255){n++;g+=p[k]}return{links:l.length,solid:n>1000,grey:Math.round(g/n)}})()`);
  };
  assert.deepEqual(await look('dark'), { links: 1, solid: true, grey: 199 });
  assert.deepEqual(await look('light'), { links: 1, solid: true, grey: 71 });
});
test('nothing on the page but the note', async () => {
  assert.equal(await t.run(`document.querySelectorAll('body > *:not(#note):not(script)').length`), 0);
  assert.equal(await t.run('document.body.innerText.trim()'), '');
});
