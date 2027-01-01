// The note is plain text, one line per line:
//   "- point", "- [ ] todo", "- [x] done", "# heading", or anything else.
// Two spaces in front of a point or todo put it one level deeper.
// Inside a line, **this** is bold and http(s) addresses are links.
// A parsed line is { kind: 'text' | 'bullet' | 'todo' | 'heading', done, level, body }.

export const DEEPEST = 8;
export const isList = line => line.kind === 'bullet' || line.kind === 'todo';

export function parseLine(text) {
  const [space] = text.match(/^[ \t]*/);
  const level = Math.min(DEEPEST, Math.floor(space.replaceAll('\t', '  ').length / 2));
  const rest = text.slice(space.length);
  let m;
  if ((m = rest.match(/^(?:- )?\[([ x]?)\] /i))) {
    return { kind: 'todo', done: m[1].toLowerCase() === 'x', level, body: rest.slice(m[0].length) };
  }
  if (rest.startsWith('- ')) return { kind: 'bullet', done: false, level, body: rest.slice(2) };
  if (text.startsWith('# ')) return { kind: 'heading', done: false, level: 0, body: text.slice(2) };
  return { kind: 'text', done: false, level: 0, body: text };
}

export function lineText({ kind, done, level, body }) {
  const mark = { todo: done ? '- [x] ' : '- [ ] ', bullet: '- ', heading: '# ', text: '' }[kind];
  return '  '.repeat(level) + mark + body;
}

// Leave a sentence's punctuation out of the address, but keep brackets that belong to it.
function trimAddress(url) {
  for (;;) {
    const last = url.at(-1);
    const opener = { ')': '(', ']': '[' }[last];
    const unbalanced = opener && url.split(last).length > url.split(opener).length;
    if (!unbalanced && !/[.,;:!?'"*>]/.test(last)) return url;
    url = url.slice(0, -1);
  }
}

// What a body looks like on screen. start and end say where each piece sits in the body.
export function runs(body) {
  const out = [];
  const add = (start, end, bold, href) => {
    if (end > start) out.push({ text: body.slice(start, end), bold, href, start, end });
  };
  const addLinked = (start, end, bold) => {
    let from = start;
    for (const m of body.slice(start, end).matchAll(/https?:\/\/[^\s]+/gi)) {
      const url = trimAddress(m[0]);
      if (!/^https?:\/\/./i.test(url)) continue;
      const at = start + m.index;
      add(from, at, bold, null);
      add(at, at + url.length, bold, url);
      from = at + url.length;
    }
    add(from, end, bold, null);
  };
  let from = 0;
  for (const m of body.matchAll(/\*\*(?![\s*])(.+?)\*\*/g)) {
    addLinked(from, m.index, false);
    addLinked(m.index + 2, m.index + 2 + m[1].length, true);
    from = m.index + m[0].length;
  }
  addLinked(from, body.length, false);
  return out;
}

// Cut a body in two, closing and reopening bold if the cut is inside it.
function cut(body, at) {
  for (const m of body.matchAll(/\*\*(?![\s*])(.+?)\*\*/g)) {
    const start = m.index + 2;
    const end = start + m[1].length;
    if (at > start && at < end) return [body.slice(0, at) + '**', '**' + body.slice(at)];
    if (at > m.index && at <= start) at = m.index;
    else if (at >= end && at < end + 2) at = end + 2;
  }
  return [body.slice(0, at), body.slice(at)];
}

export function splitLine(line, at) {
  const [before, after] = cut(line.body, at);
  const next = isList(line) ? { ...line, done: false } : { kind: 'text', done: false, level: 0 };
  // Enter at the very start pushes the line down as it is, tick and all.
  if (!before) return [{ ...next, body: '' }, { ...line }];
  return [{ ...line, body: before }, { ...next, body: after }];
}

// The first pasted line joins the one the caret is in; the rest arrive as they are.
function join(line, before, first) {
  const pasted = parseLine(first);
  if (before) return { ...line, body: before + first };
  if (line.kind === 'text') return pasted;
  if (!isList(line) || !isList(pasted)) return { ...line, body: first };
  if (pasted.kind === 'todo') return { ...pasted, level: line.level };
  return { ...line, body: pasted.body };
}

export function pasteInto(line, at, text) {
  const [before, after] = cut(line.body, at);
  const [first, ...rest] = text.replace(/\r\n?/g, '\n').split('\n');
  const lines = [join(line, before, first), ...rest.map(parseLine)];
  // Pasting whole lines in front of an existing line leaves that line as it was.
  if (rest.length && !rest.at(-1) && !before) lines[lines.length - 1] = { ...line, body: '' };
  const last = lines.at(-1);
  const caret = last.body.length;
  last.body += after;
  return { lines, index: lines.length - 1, at: caret };
}
