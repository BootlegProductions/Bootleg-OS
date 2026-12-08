import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const source = await readFile(new URL('../js/pixel-selection.js', import.meta.url));
const {selectionBounds, selectionContains, moveSelection} = await import(
  'data:text/javascript;base64,' + source.toString('base64')
);
const red = 0xff0000ff;
const blue = 0x0000ffff;
const green = 0x00ff0080;

test('reversed rectangle drags include both endpoint pixels', () => {
  const bounds = selectionBounds({x: 4, y: 3}, {x: 1, y: 2});
  assert.deepEqual(bounds, {left: 1, top: 2, right: 5, bottom: 4});
  assert.equal(selectionContains(bounds, {x: 4, y: 3}), true);
  assert.equal(selectionContains(bounds, {x: 5, y: 3}), false);
});

test('overlapping moves clear the source and preserve colours and partial alpha', () => {
  const pixels = Uint32Array.of(red, blue, 0, 0, green, 0);
  const box = selectionBounds({x: 0, y: 0}, {x: 1, y: 0});
  const move = moveSelection(pixels, 3, 2, box, 1, 0);
  assert.deepEqual([...move.pixels], [0, red, blue, 0, green, 0]);
  assert.deepEqual([...pixels], [red, blue, 0, 0, green, 0]);
  assert.deepEqual(move.bounds, {left: 1, top: 0, right: 3, bottom: 1});
});

test('the box stays inside a non-square canvas and transparent holes do not overwrite', () => {
  const pixels = Uint32Array.of(red, 0, 0, blue, 0, green);
  const box = selectionBounds({x: 0, y: 0}, {x: 1, y: 0});
  const move = moveSelection(pixels, 3, 2, box, 900, 900);
  assert.equal(move.hasPixels, true);
  assert.deepEqual(move.bounds, {left: 1, top: 1, right: 3, bottom: 2});
  assert.deepEqual([...move.pixels], [0, 0, 0, blue, red, green]);
  assert.equal(moveSelection(pixels, 3, 2, box, -1, -1), null);
});

test('moving empty pixels does not edit artwork', () => {
  const pixels = Uint32Array.of(0, red);
  const box = selectionBounds({x: 0, y: 0}, {x: 0, y: 0});
  const move = moveSelection(pixels, 2, 1, box, 1, 0);
  assert.equal(move.hasPixels, false);
  assert.deepEqual([...move.pixels], [...pixels]);
});
