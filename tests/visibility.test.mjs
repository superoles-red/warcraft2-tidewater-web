import test from 'node:test';
import assert from 'node:assert/strict';
import {fogPixels} from '../play/fog.js';
import {miniTile, viewBox} from '../play/minimap.js';

test('fog on explored ground uses alternating opaque and untouched pixels', () => {
  const shapes = new Uint8Array(16 * 1024);
  const palette = [[0,0,0],[44,44,44],[84,84,84]];
  assert.ok(fogPixels(0, 0, shapes, palette).every(n => n === 0));
  assert.ok(fogPixels(16, 16, shapes, palette).every((n, i) => n === (i % 4 === 3 ? 255 : 0)));
  const fog = fogPixels(16, 0, shapes, palette);
  for (let i = 0; i < 1024; ++i) {
    assert.equal(fog[4*i+3], (i + Math.floor(i / 32)) % 2 ? 0 : 255);
  }
  shapes.fill(1, 1024, 2048);
  shapes.fill(2, 2048 + 2, 2048 + 4);
  const edge = fogPixels(1, 2, shapes, palette);
  assert.deepEqual([...edge.slice(0,16)], [44,44,44,255, 0,0,0,0, 84,84,84,255, 84,84,84,255]);
  assert.equal(fogPixels(1, 1, shapes, palette)[7], 255);
});

test('minimap target and view rectangle scale for each standard map width', () => {
  const view = {visibleGlobal:{x:3*32+31,y:6*32}, width:14*32, height:14*32};
  for (const [width, x, size] of [[32,12,56], [64,6,28], [96,4,19], [128,3,14]]) {
    assert.deepEqual(viewBox(view, width, 32), [x, x*2, size, size]);
    assert.equal(miniTile(x, width), 3);
    assert.equal(miniTile(-1, width), 0);
    assert.equal(miniTile(128, width), width - 1);
  }
  assert.equal(miniTile(2.99, 96), 1);
  assert.equal(viewBox({...view, width:15*32}, 96, 32)[2], 21);
});
