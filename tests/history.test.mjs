import test from 'node:test';
import assert from 'node:assert/strict';
import { History } from '../new-tab-note/history.js';
const s = text => ({ text, at: null });

test('a burst of typing is one step, a pause starts another', () => {
  const h = new History(s(''));
  h.record(s('a'), false, 10000); h.record(s('ab'), false, 10100); h.record(s('abc'), false, 12000);
  assert.equal(h.undo().text, 'ab'); assert.equal(h.undo().text, ''); assert.equal(h.undo(), null);
  assert.equal(h.redo().text, 'ab'); assert.equal(h.redo().text, 'abc'); assert.equal(h.redo(), null);
});
test('long unbroken typing still splits', () => {
  const h = new History(s(''));
  for (let i = 1; i <= 40; i++) h.record(s('x'.repeat(i)), false, 10000 + i * 100);
  assert.ok(h.saved().undo.length >= 2);
});
test('own steps stand alone, and typing clears redo', () => {
  const h = new History(s(''));
  h.record(s('a'), false, 10000); h.record(s('A'), true, 10050); h.record(s('Ab'), false, 10100);
  assert.equal(h.undo().text, 'A'); assert.equal(h.undo().text, 'a');
  h.record(s('new'), false, 20000);
  assert.equal(h.redo(), null);
});
test('same text is not a step', () => {
  const h = new History(s('a')); h.record(s('a'), true, 1); assert.equal(h.undo(), null);
});
test('keeps 200 steps', () => {
  const h = new History(s('0'));
  for (let i = 1; i <= 300; i++) h.record(s(String(i)), true, i);
  assert.equal(h.saved().undo.length, 200); assert.equal(h.undo().text, '299');
});
test('a very long note keeps fewer steps, newest first', () => {
  const h = new History(s(''));
  for (let i = 0; i < 50; i++) h.record(s(i + 'x'.repeat(100000)), true, i);
  const { undo } = h.saved();
  assert.ok(undo.reduce((n, x) => n + x.text.length, 0) <= 1e6);
  assert.ok(undo.length >= 5); assert.ok(undo.at(-1).text.startsWith('48x'));
});
test('picks up where a closed tab left off', () => {
  const h = new History(s('a')); h.record(s('b'), true, 1);
  const { undo, redo } = JSON.parse(JSON.stringify(h.saved()));
  assert.equal(new History(s('b'), undo, redo).undo().text, 'a');
});
