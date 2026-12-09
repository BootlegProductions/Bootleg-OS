import test from 'node:test';
import assert from 'node:assert/strict';
import {fillRgba, floodRegion, plotPixelShape} from '../js/editor-paint.mjs';

test('scanline fill stays within a diagonal or closed outline', () => {
  const data = [0, 1, 0, 1, 0, 1, 0, 1, 0];
  assert.equal(floodRegion(3, 3, 1, 1, i => data[i] === 0, i => {data[i] = 2;}), 1);
  assert.deepEqual(data, [0, 1, 0, 1, 2, 1, 0, 1, 0]);
});

test('RGBA fill treats fully transparent pixels as connected regardless of hidden RGB', () => {
  const rgba = new Uint8ClampedArray([
    120, 200, 17, 0,  0, 0, 0, 255,  160, 110, 60, 0,
    123, 220, 35, 0,  0, 0, 0, 255,  90, 12, 37, 0,
  ]);
  assert.equal(fillRgba(rgba, 3, 2, 0, 0, [255, 5, 80, 255], 16), 2);
  assert.deepEqual([...rgba.slice(12, 16)], [255, 5, 80, 255]);
  assert.deepEqual([...rgba.slice(20)], [90, 12, 37, 0]);
});

test('similarly coloured redraw terminates and only affects a connected matching region', () => {
  const rgba = new Uint8ClampedArray([
    200, 200, 200, 255, 203, 202, 201, 250, 40, 40, 40, 255, 202, 202, 202, 255,
  ]);
  assert.equal(fillRgba(rgba, 4, 1, 0, 0, [205, 205, 205, 255], 6), 2);
  assert.deepEqual([...rgba], [
    205, 205, 205, 255, 205, 205, 205, 255, 40, 40, 40, 255, 202, 202, 202, 255,
  ]);
});

test('rectangle and ellipse enclose a fillable area in either drag direction', () => {
  for (const tool of ['rectangle', 'ellipse']) {
    for (const [from, to] of [[{x: 2, y: 2}, {x: 8, y: 6}], [{x: 8, y: 6}, {x: 2, y: 2}]]) {
      const data = new Uint8Array(11 * 9);
      plotPixelShape(tool, from, to, (x, y) => {data[y * 11 + x] = 1;});
      assert.ok(floodRegion(11, 9, 5, 4, i => data[i] === 0, i => {data[i] = 2;}) > 0);
      assert.equal(data[0], 0);
    }
  }
});

test('freehand segment and collapsed shapes include both endpoints', () => {
  const points = [];
  plotPixelShape('ellipse', {x: 2, y: 3}, {x: 2, y: 7}, (x, y) => points.push([x, y]));
  assert.deepEqual(points, [[2, 3], [2, 4], [2, 5], [2, 6], [2, 7]]);
});
