import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keymap, canBind, eventKey, keyLabel } from '../src/commands/keymap.js';

const entries = [
  { id: 'tool:fill', keys: ['KeyG'], shared: true },
  { id: 'tool:gradient', keys: ['KeyG'], shared: true },
  { id: 'tool:pen', keys: ['KeyP'], shared: true },
  { id: 'flip', keys: ['KeyA'] },
  { id: 'undo', keys: ['Ctrl+KeyZ'] },
  { id: 'redo', keys: ['Ctrl+KeyY', 'Ctrl+Shift+KeyZ'] },
  { id: 'bare', keys: [] },
];

test('단축키: 다른 명령의 키를 가져오고, 놓으면 원래 자리로 돌아간다', () => {
  const map = new Keymap(entries);
  assert.deepEqual(map.conflicts('flip', 'KeyP'), ['tool:pen']);
  map.set('flip', ['KeyP']);
  assert.deepEqual([map.keysOf('flip'), map.keysOf('tool:pen'), map.ownersOf('KeyA')], [['KeyP'], [], []]);
  map.reset('flip');
  assert.deepEqual([map.keysOf('flip'), map.keysOf('tool:pen')], [['KeyA'], ['KeyP']]);
  assert.deepEqual(map.custom, {});
});

test('단축키: 바꾼 것끼리도 한 키에 임자는 하나다', () => {
  const map = new Keymap(entries);
  map.set('bare', ['KeyQ']);
  map.set('undo', ['Ctrl+KeyZ', 'KeyQ']);
  assert.deepEqual([map.keysOf('bare'), map.keysOf('undo'), map.ownersOf('KeyQ')], [[], ['Ctrl+KeyZ', 'KeyQ'], ['undo']]);
  assert.equal(map.isCustom('bare'), false);
  map.set('flip', ['Ctrl+Shift+KeyZ']);
  assert.deepEqual(map.keysOf('redo'), ['Ctrl+KeyY']);
  map.set('redo', ['Ctrl+KeyY', 'Ctrl+Shift+KeyZ']);
  assert.deepEqual([map.keysOf('flip'), map.keysOf('redo').length], [[], 2]);
});

test('단축키: 도구끼리는 한 키를 함께 쓴다', () => {
  const map = new Keymap(entries);
  assert.deepEqual(map.ownersOf('KeyG'), ['tool:fill', 'tool:gradient']);
  assert.deepEqual(map.conflicts('tool:pen', 'KeyG'), []);
  map.set('tool:pen', ['KeyG']);
  assert.equal(map.ownersOf('KeyG').length, 3);
  map.set('flip', ['KeyG']);
  assert.deepEqual([map.ownersOf('KeyG'), map.keysOf('tool:fill'), map.keysOf('tool:pen')], [['flip'], [], []]);
});

test('단축키: 저장된 값이 망가졌거나 옛것이어도 열린다', () => {
  assert.deepEqual(new Keymap(entries, null).custom, {});
  const map = new Keymap(entries, { gone: ['KeyQ'], flip: 'KeyQ', undo: [3, 'Space', 'Shift+Ctrl+KeyU'], bare: ['Ctrl+Shift+KeyU'] });
  assert.deepEqual([map.keysOf('flip'), map.keysOf('undo'), map.keysOf('bare')], [['KeyA'], ['Ctrl+Shift+KeyU'], []]);
});

test('단축키: 이름과 쓸 수 없는 키', () => {
  assert.equal(keyLabel('Ctrl+Shift+KeyN'), 'Ctrl+Shift+N');
  assert.equal(keyLabel('Ctrl+Numpad0'), 'Ctrl+Num 0');
  assert.equal(eventKey({ altKey: true, shiftKey: true, ctrlKey: true, code: 'KeyK' }), 'Ctrl+Shift+Alt+KeyK');
  for (const ok of ['KeyA', 'Alt+F4', 'Shift+Alt+KeyS', 'BracketLeft', 'NumpadAdd', 'ArrowUp', 'Enter', 'F5']) assert.ok(canBind(ok), ok);
  for (const no of ['Space', 'Ctrl+Space', 'Escape', 'ShiftLeft', 'Shift+ShiftLeft', 'Alt+AltRight', 'Lang1', '', 'Ctrl+', 'NonConvert']) assert.ok(!canBind(no), no);
});
