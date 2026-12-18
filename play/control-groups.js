// The regular selection is transient. Presets hold stable world IDs, never
// reusable slots or the positions units occupied when the group was made.
export const groupLimit = 9;
export const memberLimit = 9;

const own = (world, unit) => unit.owner === world.player && unit.hp > 0 && !unit.dying;

export function groupSelection(world) {
  const ids = world.selection;
  if (!ids.length || ids.length > memberLimit) return [];
  return ids.every(id => world.units.some(u => u.id === id && own(world, u))) ? [...ids] : [];
}

export function livingGroups(groups, world) {
  if (!Array.isArray(groups)) return [];
  if (!groups.length) return groups;
  const alive = new Set(world.sheltered?.map(([id]) => id));
  for (const u of world.units) if (own(world, u)) alive.add(u.id);
  const result = [];
  for (const group of groups.slice(0, groupLimit)) {
    if (!Array.isArray(group)) continue;
    const kept = [...new Set(group.slice(0, memberLimit).filter(id => alive.has(id)))];
    if (kept.length) result.push(kept.length === group.length ? group : kept);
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

// Only the disband gesture depends on an earlier tap.
export function groupTaps(delay = 350) {
  let last;
  function reset() {
    last = null;
  }
  function tap(group, index, world, now = performance.now()) {
    if (last?.group === group && last.index === index && now - last.time < delay) {
      reset();
      return 'disband';
    }
    last = {group, index, time:now};
    return groupSelected(group, world) ? 'center' : 'select';
  }
  return {tap, reset};
}
