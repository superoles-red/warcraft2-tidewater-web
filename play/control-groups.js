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

// An isolated first tap selects immediately. Only a repeated single tap
// needs to wait for the double-tap window before the camera is moved.
export function groupTaps(center, delay = 350) {
  let selected, last, pending;
  function cancelPair() {
    clearTimeout(pending);
    last = null;
  }
  function reset() {
    cancelPair();
    selected = null;
  }
  function tap(group, index, matches, now = performance.now()) {
    if (last?.group === group && last.index === index && now - last.time < delay) {
      reset();
      return 'disband';
    }
    cancelPair();
    last = {group, index, time:now};
    if (selected === group && matches) {
      pending = setTimeout(() => {
        reset();
        center(group, index);
      }, delay);
      return 'center';
    }
    selected = group;
    return 'select';
  }
  return {tap, cancelPair, reset};
}
