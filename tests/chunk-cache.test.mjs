import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChunkCache} from '../play/chunk-cache.js';

function terrain() {
  let allocations = 0, paints = 0;
  const cache = createChunkCache(16, (x, y, spare) => {
    ++paints;
    const pair = spare ?? {id: ++allocations};
    pair.tile = [x, y];
    return pair;
  });
  function visit(left, top, width = 8, height = 5) {
    const items = cache.visible(left, top, left + width, top + height);
    assert.equal(new Set(items.map(item => item.pair)).size, width * height);
    for (const {x, y, pair} of items) {
      assert.equal(cache.get(x, y), pair);
      assert.deepEqual(pair.tile, [x, y]);
    }
    return items;
  }
  return {cache, visit, counts: () => [allocations, paints]};
}

test('zoomed-out viewport keeps more than 27 terrain/fog pairs across frames', () => {
  const {visit, counts} = terrain();
  const initial = visit(2, 1);
  assert.equal(visit(2, 1), initial);
  assert.deepEqual(counts(), [40, 40]);
  visit(1, 1);
  visit(2, 1);
  assert.deepEqual(counts(), [40, 50]);
  visit(3, 2);
  assert.deepEqual(counts(), [40, 62]);
});

test('jumping and zooming back in releases excess pairs and preserves nearby edits', () => {
  const {cache, visit, counts} = terrain();
  visit(0, 0);
  visit(8, 8);
  assert.equal(cache.get(0, 0), undefined);
  assert.deepEqual(counts(), [40, 80]);
  visit(8, 8, 4, 3);
  let retained = 0;
  for (let y = 8; y < 13; ++y)
    for (let x = 8; x < 16; ++x) if (cache.get(x, y)) ++retained;
  assert.equal(retained, 27);
  cache.get(8, 8).updated = true;
  visit(9, 8, 4, 3);
  visit(8, 8, 4, 3);
  assert.equal(cache.get(8, 8).updated, true);
});
