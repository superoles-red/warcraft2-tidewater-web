// The regular selection is transient. Presets hold stable world IDs, never
// reusable slots or the positions units occupied when the group was made.
export const groupLimit = 6;
export const memberLimit = 9;

const own = (world, unit) => unit.owner === world.player && unit.hp > 0 && !unit.dying;

export function groupSelection(world) {
  const ids = world.selection;
  if (!ids.length || ids.length > memberLimit) return [];
  return ids.every(id => world.units.some(u => u.id === id && own(world, u))) ? [...ids] : [];
}

// Troops take priority over buildings in both the box and the old selection.
// Drop buildings before counting slots, even when all nine were selected.
export function boxSelection(world, candidates, prior = world.selection) {
  const current = prior.map(id => world.units.find(u => u.id === id))
    .filter(u => u && own(world, u));
  const friendly = candidates.filter(u => own(world, u));
  const mobile = u => u.rectSelectable && !u.building;
  const include = current.some(mobile) || friendly.some(mobile) ? mobile : u => u.building;
  const ids = new Set(current.filter(include).map(u => u.id));
  for (const unit of friendly.filter(include)) {
    if (ids.size >= memberLimit) break;
    ids.add(unit.id);
  }
  if (ids.size) return [...ids];
  // Preserve inspection of a single foreign unit when starting from scratch.
  return candidates.length ? [candidates.at(-1).id] : prior;
}

export const overlaps = (unit, left, top, right, bottom) => unit.x < right && unit.x + unit.width > left &&
  unit.y < bottom && unit.y + unit.height > top;

// The first tap may have temporarily isolated the unit. Toggle membership
// against the party that was selected before that tap.
export function toggleUnitSelection(world, unit, prior = world.selection) {
  if (prior.includes(unit.id)) return prior.filter(id => id !== unit.id);
  return boxSelection(world, [unit], prior);
}

// Keep the party and fill only the free places, nearest first.
export function nearbySelection(world, leader, view, prior = world.selection) {
  const {x, y} = view.visibleGlobal;
  const radius = Math.max(14, Math.ceil(view.width / world.tileSize)) - 1;
  const neighbors = world.units.filter(unit => unit.id !== leader.id && unit.kind === leader.kind &&
    own(world, unit) && unit.rectSelectable &&
    overlaps(unit, x, y, x + view.width, y + view.height)).map(unit => {
    const dx = unit.tileX - leader.tileX, dy = unit.tileY - leader.tileY;
    const ring = Math.max(Math.abs(dx), Math.abs(dy));
    // Original BNE scans each square ring east, south, west, then north.
    const step = dy === -ring ? dx + ring : dx === ring ? 3 * ring + dy :
      dy === ring ? 5 * ring - dx : 7 * ring - dy;
    return {unit, ring, step};
  }).filter(unit => unit.ring <= radius)
    .sort((a, b) => a.ring - b.ring || a.step - b.step);
  return boxSelection(world, neighbors.map(entry => entry.unit), prior);
}

export const emptyGroups = () => Array(groupLimit).fill(null);

export function livingGroups(groups, world) {
  if (!Array.isArray(groups)) return emptyGroups();
  if (groups.length === groupLimit && groups.every(group => group === null)) return groups;
  const alive = new Set(world.sheltered?.map(([id]) => id));
  for (const u of world.units) if (own(world, u)) alive.add(u.id);
  const result = emptyGroups();
  for (let i = 0; i < groupLimit; i++) {
    const group = groups[i];
    if (!Array.isArray(group)) continue;
    const kept = [...new Set(group.slice(0, memberLimit).filter(id => alive.has(id)))];
    if (kept.length) result[i] = kept.length === group.length ? group : kept;
  }
  return result.length === groups.length && result.every((group, i) => group === groups[i]) ? groups : result;
}

export function recallGroup(group, world, view) {
  const members = world.units.filter(unit => group.includes(unit.id) && own(world, unit));
  const points = members.length ? members.map(u => [u.x + u.width / 2, u.y + u.height / 2]) :
    (world.sheltered ?? []).filter(([id]) => group.includes(id)).map(([, x, y]) => [x, y]);
  if (!points.length) return null;
  const ids = group.filter(id => members.some(u => u.id === id));
  const mean = axis => points.reduce((sum, p) => sum + p[axis], 0) / points.length;
  const x = mean(0), y = mean(1);
  // Widely separated detachments can have an empty midpoint. In that case
  // center the closest member, keeping the whole party selected.
  if (view && !points.some(([px, py]) => Math.abs(px - x) < view.width / 2 && Math.abs(py - y) < view.height / 2)) {
    const distance = p => Math.hypot(p[0] - x, p[1] - y);
    const [px, py] = points.reduce((a, b) => distance(a) <= distance(b) ? a : b);
    return {ids, x:px, y:py};
  }
  return {ids, x, y};
}

// Use the live selection for both the highlight and camera recall. A worker
// inside a mine or a passenger is still in the preset but cannot be selected.
export function groupSelected(group, {selection, sheltered}) {
  return selection.length > 0 && selection.every(id => group.includes(id)) &&
    group.every(id => selection.includes(id) || sheltered?.some(([hidden]) => id === hidden));
}

// A second tap on the same slot may precede the engine's selection reply.
export function groupTaps(delay = 350) {
  let last;
  function reset() {
    last = null;
  }
  function tap(group, index, world, now = performance.now()) {
    const twice = last?.group === group && last.index === index && now - last.time < delay;
    last = {group, index, time:now};
    return twice || groupSelected(group, world) ? 'center' : 'select';
  }
  return {tap, reset};
}
