import test from 'node:test';
import assert from 'node:assert/strict';
import {createCycles} from '../play/palette-cycles.js';

const forest = [[38,47,8], [48,56,12]];

test('forest water and attack marks follow the shared palette countdown', () => {
  const p = createCycles(forest, false);
  const water = [], attack = [];
  for (let i = 1; i <= 68; i++) {
    const result = p.advance(20, false);
    if (result.water) water.push(i);
    if (result.attack) attack.push(i);
    if (i === 8) {
      assert.equal(p.indices[38], 47);
      assert.equal(p.indices[39], 38);
      assert.equal(p.indices[48], 48);
      assert.equal(p.mark, '#0f0');
    }
    if (i === 17) assert.equal(p.mark, '#f00');
  }
  assert.deepEqual(water, [8,12,17,25,34,38,41,50,59,62,68]);
  assert.deepEqual(attack, [8,17,25,34,41,50,59,68]);
});

test('placement pulls nearby rotations forward, preserving sub-step elapsed time', () => {
  const p = createCycles(forest, false);
  assert.ok(!p.advance(19, true).blocked);
  assert.equal(p.pulse, 0);
  assert.ok(p.advance(1, true).blocked);
  assert.equal(p.pulse, 1);
  const water = [];
  for (let i = 2; i <= 39; i++) {
    const result = p.advance(20, true);
    if (result.water) water.push(i);
    assert.equal(result.blocked, i % 2 === 1);
  }
  assert.deepEqual(water, [7,11,15,23,31,35,39]);
  const paused = p.indices.slice();
  p.advance(0, false);
  assert.deepEqual(p.indices, paused);
});
