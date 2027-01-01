// Draws the note, reads it back, and handles keys, clicks and paste.
// Each child of the note is one line. The caret is tracked as an offset into a line's body text.
import { parseLine, lineText, runs, splitLine, pasteInto, isList, DEEPEST } from './format.js';

// An invisible character after bold text gives the caret somewhere to sit outside the bold.
const EDGE = '\u200b';
const OWN_FORMAT = 'application/x-new-tab-note';
const CLASS = { text: 'line', bullet: 'line bullet', todo: 'line todo', heading: 'line h' };

export function createEditor(note, onChange) {
  const sel = getSelection();
  const drawn = new WeakMap(); // line element -> the runs it was last drawn from
  let busy = false; // true while one of our own actions also triggers input events

  /* ---------- reading ---------- */

  const textNodes = el => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const out = [];
    while (walk.nextNode()) out.push(walk.currentNode);
    return out;
  };
  const clean = text => text.replaceAll(EDGE, '').replaceAll('\n', ' ');

  // Turn a line on screen back into its body text, and say where the caret is in that text.
  function read(el) {
    let body = '', bold = false, caret = null, seen = 0;
    let target = -1;
    if (el.contains(sel.focusNode)) {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.setEnd(sel.focusNode, sel.focusOffset);
      target = r.toString().length;
    }
    for (const n of textNodes(el)) {
      const text = clean(n.data);
      const isBold = !!n.parentElement.closest('strong, b');
      // Bold can't open on a space or a star, so those go in front of the marker.
      const lead = isBold && !bold ? text.match(/^[\s*]*/)[0].length : 0;
      if (text && isBold !== bold && lead < text.length) {
        body += text.slice(0, lead) + '**';
        bold = isBold;
      } else if (lead) {
        body += text;
      }
      const here = n === sel.focusNode || (sel.focusNode?.nodeType !== 3 && target <= seen + n.length);
      if (caret === null && target >= 0 && here) {
        // An edge character after bold means the caret is outside it, so close the bold first.
        if (!text && bold && !isBold) { body += '**'; bold = false; }
        const into = clean(n.data.slice(0, target - seen)).length;
        if (into >= lead) caret = body.length + into - lead;
        else caret = body.lastIndexOf(text.slice(0, lead)) + into;
      }
      body += text.slice(lead);
      seen += n.length;
    }
    if (bold) body += '**';
    if (caret === null && target >= 0) caret = target ? body.length : 0;
    return { body, caret };
  }
  function lineOf(el) {
    const c = el.classList;
    const kind = c.contains('todo') ? 'todo' : c.contains('bullet') ? 'bullet' : c.contains('h') ? 'heading' : 'text';
    return { kind, done: c.contains('done'), level: +(el.dataset.level ?? 0), body: read(el).body };
  }
  const readAll = () => [...note.children].map(el => lineText(lineOf(el))).join('\n');

  function current() {
    let n = sel.focusNode;
    while (n && n.parentNode !== note) n = n.parentNode;
    return n;
  }

  /* ---------- drawing ---------- */

  function setLevel(el, level) {
    if (level) el.dataset.level = level;
    else delete el.dataset.level;
  }

  function draw(el, line, skipLink) {
    // Text that starts with a mark becomes that kind of line now, as it would on reopening.
    line = parseLine(lineText(line));
    setLevel(el, line.level);
    el.className = CLASS[line.kind] + (line.done ? ' done' : '');
    const parts = runs(line.body);
    const nodes = parts.map(run => {
      let node = document.createTextNode(run.text);
      if (run.href && !skipLink?.(run)) {
        const a = document.createElement('a');
        a.href = run.href;
        a.append(node);
        node = a;
      }
      if (run.bold) {
        const strong = document.createElement('strong');
        strong.append(node);
        node = strong;
      }
      return node;
    });
    if (parts.at(-1)?.bold) nodes.push(document.createTextNode(EDGE));
    if (!nodes.length) nodes.push(document.createElement('br'));
    el.replaceChildren(...nodes);
    drawn.set(el, parts);
    return el;
  }
  const make = line => draw(document.createElement('div'), line);

  // Only for a line that was just drawn, or with Infinity for the end of any line.
  function setCaret(el, at) {
    const nodes = textNodes(el);
    if (!nodes.length) return sel.collapse(el, 0);
    if (at === Infinity) return sel.collapse(nodes.at(-1), nodes.at(-1).length);
    const parts = drawn.get(el);
    for (let i = 0; i < parts.length; i++) {
      const { start, end, bold } = parts[i];
      if (at <= end || (i === parts.length - 1 && !bold)) {
        // Just past a bold piece: sit outside it, not at its edge.
        if (at <= start && i && parts[i - 1].bold && !bold) {
          nodes[i].data = EDGE + nodes[i].data;
          return sel.collapse(nodes[i], 1);
        }
        return sel.collapse(nodes[i], Math.max(0, Math.min(at, end) - start));
      }
    }
    sel.collapse(nodes.at(-1), nodes.at(-1).length);
  }

  // Everything on screen that affects how a line looks, for spotting when it needs redrawing.
  const look = el => el.className + (el.dataset.level ?? '') + textNodes(el).filter(n => clean(n.data)).map(n => {
    const p = n.parentElement;
    return `\n${p.closest('strong, b') ? 'b' : ''}|${p.closest('a')?.getAttribute('href') ?? ''}|${clean(n.data)}`;
  }).join('') + (el.querySelector('span, font, i, u, [style], div') ? 'untidy' : '');

  // Redraw a line if what was typed changes how it should look.
  function refresh(el, typing) {
    const { body, caret } = read(el);
    let line = lineOf(el);
    let at = caret;
    line = parseLine(lineText(line));
    if (at !== null) at = Math.max(0, at - (body.length - line.body.length));
    // Leave an address alone while the caret is still at its end.
    const skip = typing && at !== null ? run => at === run.end : null;
    const fresh = draw(document.createElement('div'), line, skip);
    if (look(fresh) === look(el) && (line.body || !el.textContent)) return;
    el.className = fresh.className;
    setLevel(el, line.level);
    el.replaceChildren(...fresh.childNodes);
    drawn.set(el, drawn.get(fresh));
    if (at !== null && document.activeElement === note) setCaret(el, at);
  }

  // The browser's own editing can leave stray nodes behind; put everything back in lines.
  function tidy() {
    for (const n of [...note.childNodes]) {
      if (n.nodeType === 1 && n.tagName === 'DIV' && n.classList.contains('line')) continue;
      const text = clean(n.textContent);
      const held = n.contains(sel.focusNode) ? read(n.nodeType === 1 ? n : note).caret : null;
      const el = make(parseLine(text));
      n.replaceWith(el);
      if (held !== null) setCaret(el, Math.min(held, text.length));
    }
    if (!note.firstChild) {
      const el = make(parseLine(''));
      note.append(el);
      if (document.activeElement === note) setCaret(el, 0);
    }
  }

  function snapshot() {
    const el = document.activeElement === note ? current() : null;
    return { text: readAll(), at: el ? [[...note.children].indexOf(el), read(el).caret] : null };
  }

  function show({ text, at }, focus) {
    const had = document.activeElement === note;
    const keep = had && !focus ? snapshot().at : at;
    note.replaceChildren(...text.split('\n').map(t => make(parseLine(t))));
    if (focus) note.focus();
    if (!focus && !had) return;
    const el = note.children[keep?.[0]] ?? note.lastChild;
    setCaret(el, keep ? keep[1] : Infinity);
    if (focus) el.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- editing ---------- */

  function removeSelection() {
    if (sel.isCollapsed) return;
    busy = true;
    document.execCommand('delete');
    busy = false;
    tidy();
  }
  function act(change) {
    const el = current();
    if (!el) return;
    change(el, read(el).caret ?? 0);
    onChange(true);
  }

  function edited(e) {
    if (busy || e.isComposing) return;
    tidy();
    if (note.children.length === 1 && !clean(note.textContent) && e.inputType?.startsWith('delete')) {
      draw(note.firstChild, parseLine(''));
      setCaret(note.firstChild, 0);
    }
    const here = current();
    for (const el of note.children) if (el === here || /untidy$/.test(look(el))) refresh(el, true);
    onChange(false);
  }
  note.addEventListener('input', edited);
  note.addEventListener('compositionend', edited);

  note.addEventListener('beforeinput', e => {
    if (/^format(?!Bold)/.test(e.inputType)) e.preventDefault();
  });

  const toggle = el => { el.classList.toggle('done'); onChange(true); };

  note.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (!sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      for (const el of note.children) {
        const line = lineOf(el);
        if (!isList(line) || !range.intersectsNode(el)) continue;
        setLevel(el, Math.max(0, Math.min(DEEPEST, line.level + (e.shiftKey ? -1 : 1))));
      }
      onChange(true);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) {
        const el = current();
        if (el?.classList.contains('todo')) toggle(el);
        return;
      }
      removeSelection();
      act((el, at) => {
        const line = lineOf(el);
        if (isList(line) && !line.body) {
          // An empty point steps out a level, then leaves the list.
          draw(el, line.level ? { ...line, level: line.level - 1 } : parseLine(''));
          return setCaret(el, 0);
        }
        const [first, second] = splitLine(line, at);
        draw(el, first);
        const next = make(second);
        el.after(next);
        setCaret(next, 0);
        next.scrollIntoView({ block: 'nearest' });
      });
    } else if (e.key === 'Backspace' && sel.isCollapsed) {
      const el = current();
      if (!el) return;
      if (read(el).caret === 0) {
        const line = lineOf(el), before = el.previousElementSibling;
        if (line.kind === 'text' && !before) return;
        e.preventDefault();
        act(() => {
          if (line.kind !== 'text') {
            draw(el, line.level ? { ...line, level: line.level - 1 } : { ...line, kind: 'text', done: false });
            return setCaret(el, 0);
          }
          const joined = lineOf(before);
          const at = joined.body.length;
          el.remove();
          draw(before, { ...joined, body: joined.body + line.body });
          setCaret(before, at);
        });
      } else {
        // Step over the invisible edge character so Backspace removes a real letter.
        const n = sel.focusNode, o = sel.focusOffset;
        if (n.nodeType === 3 && o && n.data[o - 1] === EDGE) {
          const nodes = textNodes(el), prev = nodes[nodes.indexOf(n) - 1];
          n.deleteData(o - 1, 1);
          if (prev && o === 1) sel.collapse(prev, prev.length);
        }
      }
    }
  });

  /* ---------- copy and paste ---------- */

  function copy(e) {
    if (sel.isCollapsed) return;
    e.preventDefault();
    const box = document.createElement('div');
    box.append(sel.getRangeAt(0).cloneContents());
    const lines = box.querySelector('.line') ? [...box.children] : [box];
    const lead = el => '  '.repeat(el.dataset.level ?? 0) + (el.classList.contains('bullet') ? '- ' : '');
    e.clipboardData.setData('text/plain', lines.map(el => lead(el) + clean(el.textContent)).join('\n'));
    e.clipboardData.setData(OWN_FORMAT, lines.map(el => lineText(lineOf(el))).join('\n'));
  }
  note.addEventListener('copy', copy);
  note.addEventListener('cut', e => {
    if (sel.isCollapsed) return;
    copy(e);
    removeSelection();
    if (!clean(note.textContent)) show({ text: '', at: null }, true);
    onChange(true);
  });
  note.addEventListener('paste', e => {
    e.preventDefault();
    const text = e.clipboardData.getData(OWN_FORMAT) || e.clipboardData.getData('text/plain');
    if (!text) return;
    removeSelection();
    act((el, at) => {
      const { lines, index, at: caret } = pasteInto(lineOf(el), at, text.replaceAll(EDGE, ''));
      const made = lines.map(make);
      el.replaceWith(...made);
      setCaret(made[index], caret);
      made[index].scrollIntoView({ block: 'nearest' });
    });
  });
  note.addEventListener('dragstart', e => e.preventDefault());
  note.addEventListener('drop', e => e.preventDefault());

  /* ---------- mouse ---------- */

  note.addEventListener('mousedown', e => {
    const el = e.target.closest('.todo');
    if (el && e.button === 0 && e.clientX < el.getBoundingClientRect().left) {
      e.preventDefault();
      toggle(el);
    }
  });
  note.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (a && sel.isCollapsed) {
      e.preventDefault();
      open(a.href, '_blank', 'noopener');
    }
  });
  // Clicking any blank part of the page starts writing at the end.
  document.addEventListener('mousedown', e => {
    if (e.button !== 0 || note.contains(e.target) || !note.isContentEditable) return;
    e.preventDefault();
    note.focus();
    setCaret(note.lastChild, Infinity);
  });

  // Once the caret leaves a line, finish off any address that was still being typed.
  let last = null;
  document.addEventListener('selectionchange', () => {
    const el = document.activeElement === note ? current() : null;
    if (last && last !== el && last.isConnected) refresh(last, false);
    last = el;
  });

  return { show, snapshot };
}
