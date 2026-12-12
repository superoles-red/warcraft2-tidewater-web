// Terrain and fog share a pair of canvases per chunk. Keep the entire viewport
// resident even when zoomed out, and recycle only pairs outside the new view.
export function createChunkCache(columns, prepare, capacity = 27) {
  const cache = new Map();
  let region;
  const key = (x, y) => y * columns + x;

  function visible(left, top, right, bottom) {
    if (region && region.left === left && region.top === top &&
        region.right === right && region.bottom === bottom) return region.items;

    const items = [];
    const limit = Math.max(capacity, (right - left) * (bottom - top));
    // Protect all hits before allocating the first missing chunk. A westward
    // scroll can otherwise evict a chunk we are about to use in the same row.
    for (let y = top; y < bottom; ++y) {
      for (let x = left; x < right; ++x) {
        const id = key(x, y);
        const pair = cache.get(id);
        if (pair) cache.delete(id);
        items.push({x, y, pair});
      }
    }
    for (const item of items) {
      if (item.pair) continue;
      let spare;
      if (cache.size + items.length > limit) {
        const oldest = cache.keys().next().value;
        spare = cache.get(oldest);
        cache.delete(oldest);
      }
      item.pair = prepare(item.x, item.y, spare);
    }
    while (cache.size + items.length > limit) cache.delete(cache.keys().next().value);
    for (const {x, y, pair} of items) cache.set(key(x, y), pair);
    region = {left, top, right, bottom, items};
    return items;
  }

  return {visible, get: (x, y) => cache.get(key(x, y))};
}
