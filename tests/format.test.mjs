import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, lineText, runs, splitLine, pasteInto } from '../new-tab-note/format.js';

const T = (body, kind = 'text', done = false, level = 0) => ({ kind, done, level, body });
const B = (body, level = 0) => T(body, 'bullet', false, level);
const seen = body => runs(body).map(r => (r.bold ? 'B:' : '') + (r.href ? 'L:' : '') + r.text);

test('lines parse and write back', () => {
  assert.deepEqual(parseLine('[] eggs'), T('eggs', 'todo'));
  assert.deepEqual(parseLine('- [ ] eggs'), T('eggs', 'todo'));
  assert.deepEqual(parseLine('- [X] eggs'), T('eggs', 'todo', true));
  assert.deepEqual(parseLine('# Week'), T('Week', 'heading'));
  assert.deepEqual(parseLine('#tag'), T('#tag'));
  assert.deepEqual(parseLine('- point'), B('point'));
  assert.deepEqual(parseLine('  - sub'), B('sub', 1));
  assert.deepEqual(parseLine('\t\t- sub'), B('sub', 2));
  assert.deepEqual(parseLine('  - [x] sub'), T('sub', 'todo', true, 1));
  assert.deepEqual(parseLine('-5 degrees'), T('-5 degrees'));
  assert.deepEqual(parseLine('  indented'), T('  indented'));
  for (const s of ['', '- [ ] a', '- [x] a', '# a', 'a **b** c', '- [ ] # a', '- [ ] ', '- a', '- ', '    - a', '  - [ ] a', '  a'])
    assert.equal(lineText(parseLine(s)), s);
});
test('bold', () => {
  assert.deepEqual(seen('a **b c** d'), ['a ', 'B:b c', ' d']);
  assert.deepEqual(seen('**a****b**'), ['B:a', 'B:b']);
  for (const s of ['2 ** 3 ** 4', '**********', '**open', '****']) assert.deepEqual(seen(s), [s]);
  assert.deepEqual(seen(''), []);
});
test('run positions point into the source', () => {
  const s = 'a **b** https://x.co';
  for (const r of runs(s)) assert.equal(s.slice(r.start, r.end), r.text);
});
test('links', () => {
  assert.deepEqual(seen('see https://x.co/a.'), ['see ', 'L:https://x.co/a', '.']);
  assert.deepEqual(seen('(https://x.co)'), ['(', 'L:https://x.co', ')']);
  assert.deepEqual(seen('https://en.wikipedia.org/wiki/A_(b)'), ['L:https://en.wikipedia.org/wiki/A_(b)']);
  assert.deepEqual(seen('**https://x.co**'), ['B:L:https://x.co']);
  assert.deepEqual(seen('javascript:alert(1) https://'), ['javascript:alert(1) https://']);
});
test('split', () => {
  assert.deepEqual(splitLine(T('abcd', 'todo', true), 2), [T('ab', 'todo', true), T('cd', 'todo')]);
  assert.deepEqual(splitLine(T('abcd', 'todo', true), 0), [T('', 'todo'), T('abcd', 'todo', true)]);
  assert.deepEqual(splitLine(T('abcd', 'heading'), 4), [T('abcd', 'heading'), T('')]);
  assert.deepEqual(splitLine(T('abcd', 'heading'), 0), [T(''), T('abcd', 'heading')]);
  assert.deepEqual(splitLine(T('x **ab** y'), 5), [T('x **a**'), T('**b** y')]);
  assert.deepEqual(splitLine(T('x **ab** y'), 6), [T('x **ab**'), T(' y')]);
  assert.deepEqual(splitLine(T('x **ab** y'), 4), [T('x '), T('**ab** y')]);
});
test('lists split and paste at their own depth', () => {
  assert.deepEqual(splitLine(B('abcd', 2), 2), [B('ab', 2), B('cd', 2)]);
  assert.deepEqual(splitLine(B('abcd', 1), 0), [B('', 1), B('abcd', 1)]);
  assert.deepEqual(pasteInto(B('', 2), 0, '- a').lines, [B('a', 2)]);
  assert.deepEqual(pasteInto(B('', 1), 0, '- [x] a').lines, [T('a', 'todo', true, 1)]);
  assert.deepEqual(pasteInto(T('', 'todo'), 0, '- a').lines, [T('a', 'todo')]);
  assert.deepEqual(pasteInto(T(''), 0, '- a\n  - b').lines, [B('a'), B('b', 1)]);
  assert.deepEqual(pasteInto(B('x'), 1, 'y').lines, [B('xy')]);
});
test('paste', () => {
  assert.deepEqual(pasteInto(T('ad'), 1, 'bc'), { lines: [T('abcd')], index: 0, at: 3 });
  assert.deepEqual(pasteInto(T(''), 0, '- [x] a\r\n# b'), { lines: [T('a', 'todo', true), T('b', 'heading')], index: 1, at: 1 });
  assert.deepEqual(pasteInto(T('ad', 'todo', true), 1, 'b\nc'), { lines: [T('ab', 'todo', true), T('cd')], index: 1, at: 1 });
  assert.deepEqual(pasteInto(T('end'), 0, 'x\n'), { lines: [T('x'), T('end')], index: 1, at: 0 });
  assert.deepEqual(pasteInto(T('', 'todo'), 0, 'milk'), { lines: [T('milk', 'todo')], index: 0, at: 4 });
  assert.deepEqual(pasteInto(T('', 'todo'), 0, '- [ ] milk'), { lines: [T('milk', 'todo')], index: 0, at: 4 });
});
