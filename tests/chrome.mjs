// Drives the installed Google Chrome, with a throwaway profile, over its debugging pipe.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const BINARY = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const wait = ms => new Promise(r => setTimeout(r, ms));

export async function launch(extension) {
  const profile = mkdtempSync(join(tmpdir(), 'new-tab-note-'));
  const chrome = spawn(BINARY, [
    `--user-data-dir=${profile}`, '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    '--no-first-run', '--no-default-browser-check', '--disable-sync', '--use-mock-keychain', '--window-size=1280,800', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [toChrome, fromChrome] = [chrome.stdio[3], chrome.stdio[4]];
  let id = 0, buffer = '';
  const pending = new Map();
  fromChrome.setEncoding('utf8').on('data', d => {
    buffer += d;
    const parts = buffer.split('\0');
    buffer = parts.pop();
    for (const p of parts) {
      const m = JSON.parse(p), job = pending.get(m.id);
      if (!job) continue;
      pending.delete(m.id);
      m.error ? job.reject(new Error(`${job.method}: ${m.error.message}`)) : job.resolve(m.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((res, reject) => {
    pending.set(++id, { resolve: res, reject, method });
    toChrome.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });

  const { id: extensionId } = await send('Extensions.loadUnpacked', { path: resolve(extension) });
  const pages = async () => (await send('Target.getTargets')).targetInfos.filter(t => t.type === 'page');

  async function newTab() {
    const { targetId } = await send('Target.createTarget', { url: 'chrome://newtab/' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cdp = (m, p) => send(m, p, sessionId);
    const run = async code => {
      const r = await cdp('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const KEYS = { Enter: 13, Backspace: 8, ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, ArrowDown: 40, z: 90, b: 66, a: 65, Tab: 9 };
    const MOD = { alt: 1, ctrl: 2, cmd: 4, shift: 8 };
    const tab = {
      targetId, cdp, run,
      async key(name, { mods = [], commands = [], times = 1 } = {}) {
        for (let i = 0; i < times; i++) {
          const e = { key: name, windowsVirtualKeyCode: KEYS[name], modifiers: mods.reduce((n, m) => n | MOD[m], 0), commands };
          await cdp('Input.dispatchKeyEvent', { ...e, type: 'rawKeyDown' });
          await cdp('Input.dispatchKeyEvent', { ...e, type: 'keyUp' });
        }
      },
      async type(text) {
        for (const c of text) {
          await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c });
          await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: c });
        }
      },
      enter: n => tab.key('Enter', { times: n }),
      backspace: n => tab.key('Backspace', { commands: ['deleteBackward'], times: n }),
      left: n => tab.key('ArrowLeft', { commands: ['moveLeft'], times: n }),
      tab: n => tab.key('Tab', { times: n }),
      untab: n => tab.key('Tab', { mods: ['shift'], times: n }),
      home: () => tab.key('ArrowLeft', { mods: ['cmd'], commands: ['moveToBeginningOfLine'] }),
      end: () => tab.key('ArrowDown', { mods: ['cmd'], commands: ['moveToEndOfDocument'] }),
      selectAll: () => tab.key('a', { mods: ['cmd'], commands: ['selectAll'] }),
      bold: () => tab.key('b', { mods: ['cmd'], commands: ['toggleBold'] }),
      undo: n => tab.key('z', { mods: ['cmd'], times: n }),
      redo: n => tab.key('z', { mods: ['cmd', 'shift'], times: n }),
      async click(x, y, drag) {
        const e = { x, y, button: 'left', clickCount: 1 };
        await cdp('Input.dispatchMouseEvent', { ...e, type: 'mousePressed' });
        if (drag) await cdp('Input.dispatchMouseEvent', { ...e, ...drag, type: 'mouseMoved', buttons: 1 });
        await cdp('Input.dispatchMouseEvent', { ...e, ...drag, type: 'mouseReleased' });
      },
      box: selector => run(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()`),
      paste: text => run(`(()=>{const d=new DataTransfer();d.setData('text/plain',${JSON.stringify(text)});
        d.setData('text/html','<img src=x onerror="window.hacked=1">');
        document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`),
      // What is on screen: one string per line, e.g. "todo done|buy <b>oat</b> milk"
      lines: () => run(`[...document.querySelectorAll('#note > *')].map(l => l.className.replace('line','').trim() + (l.dataset.level ? ' ' + l.dataset.level : '') + '|' +
        l.innerHTML.replaceAll('\\u200b','').replace('<br>','').replace(/<a href="[^"]*">/g,'<a>').replaceAll('strong>','b>'))`),
      stored: () => run(`chrome.storage.local.get('note').then(r => r.note?.text)`),
      clear: async () => { await tab.click(640, 700); await tab.selectAll(); await tab.backspace(1); },
      shot: async () => Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'),
      close: () => send('Target.closeTarget', { targetId }),
    };
    for (let i = 0; i < 50 && !(await run(`document.querySelector('#note')?.isContentEditable`)); i++) await wait(50);
    return tab;
  }
  return {
    send, extensionId, pages, newTab,
    async quit() {
      const gone = new Promise(r => chrome.on('exit', r));
      send('Browser.close').catch(() => {});
      await Promise.race([gone, wait(3000)]);
      if (chrome.exitCode === null) chrome.kill();
      await wait(200);
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
