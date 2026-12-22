import test from 'node:test';
import assert from 'node:assert/strict';
import {boxSelection, emptyGroups, groupSelected, groupSelection, groupTaps, livingGroups, nearbySelection, recallGroup,
  toggleUnitSelection} from '../play/control-groups.js';
import {sameUnits} from '../play/map-renderer.js';

const unit = (id, extra) => ({id, x:32, y:64, width:32, height:32, hp:60, owner:1, rectSelectable:true, ...extra});
const world = {
  player:1, selection:[1, 3],
  units:[unit(1), unit(2, {owner:0}), unit(3, {x:96}), unit(4, {dying:true}), unit(5, {hp:0}),
    unit(6, {building:true, rectSelectable:false, width:128, height:128})],
  sheltered:[[7, 256, 512]],
};

test('a preset copies a valid own selection and allows buildings', () => {
  assert.deepEqual(groupSelection(world), [1,3]);
  assert.notEqual(groupSelection(world), world.selection);
  assert.deepEqual(groupSelection({...world, selection:[6]}), [6]);
  for (const selection of [[], [1,2], [4], [5], [7], [123], Array(10).fill(1)]) {
    assert.deepEqual(groupSelection({...world, selection}), []);
  }
});

test('only the last loss frees a slot, leaving all later numbers intact', () => {
  const groups = [[1,3,4], [2], [5], [6], [7], [1,2]];
  const live = livingGroups(groups, world);
  assert.deepEqual(live, [[1,3], null, null, [6], [7], [1]]);
  assert.equal(live[3], groups[3]);
  assert.equal(livingGroups(live, world), live);
  assert.deepEqual(groups[0], [1,3,4]);
  assert.deepEqual(livingGroups(undefined, world), emptyGroups());
  assert.deepEqual(livingGroups([null, [1,1], ...Array(12).fill([3])], world), [null, [1], ...Array(4).fill([3])]);
});

test('recall keeps selection order and uses the current centers, including a sheltered group', () => {
  assert.deepEqual(recallGroup([3,1,7], world), {ids:[3,1], x:80, y:80});
  assert.deepEqual(recallGroup([6], world), {ids:[6], x:96, y:128});
  assert.deepEqual(recallGroup([7], world), {ids:[], x:256, y:512});
  assert.deepEqual(recallGroup([7], {...world, units:[unit(7)]}), {ids:[7], x:48, y:80});
  assert.equal(recallGroup([2,4,5], world), null);
  const split = recallGroup([1,3], world, {width:50, height:50});
  assert.deepEqual(split.ids, [1,3]);
  assert.ok([48,112].includes(split.x));
});

test('a stationary unit repaints when an overlay, flight height or draw order changes', () => {
  const u = unit(1, {fire:[19,0]});
  assert.ok(sameUnits([u], [structuredClone(u)]));
  for (const delta of [{fire:[19,1]}, {fire:[20,0]}, {fire:undefined}, {charms:1}, {charms:16},
    {air:true}, {bob:1}, {flash:8}, {drawRank:12}]) {
    assert.equal(sameUnits([u], [{...u,...delta}]), false);
  }
});

test('a highlighted group centers immediately after creation, panning and repeated recalls', () => {
  const taps = groupTaps(), group = [3,1];
  assert.equal(taps.tap(group, 0, world, 0), 'center');
  assert.equal(taps.tap(group, 0, world, 400), 'center');
  taps.reset(); // A map swipe breaks the double tap, even inside 350 ms.
  assert.equal(taps.tap(group, 0, world, 490), 'center');
  taps.reset();
  assert.equal(taps.tap([...group], 0, world, 600), 'center');
  assert.equal(taps.tap(group, 0, {...world, selection:[1]}, 1000), 'select');
  assert.equal(taps.tap(group, 0, world, 1350), 'center');
});

test('selection matches the available members, in any order, after shelter or losses', () => {
  assert.ok(groupSelected([3,1,7], world));
  assert.ok(groupSelected(livingGroups([[4,3,1]], world)[0], world));
  assert.ok(!groupSelected([1], world));
  assert.ok(!groupSelected([3,1,6], world));
  assert.ok(!groupSelected([7], {...world, selection:[]}));
  assert.ok(!groupSelected([3,1,7], {...world, sheltered:[]}));
});

test('double tap centers even while the selection response is pending', () => {
  const taps = groupTaps(), a = [1], b = [6];
  assert.equal(taps.tap(b, 1, world, 0), 'select');
  assert.equal(taps.tap(b, 1, world, 200), 'center');
  assert.equal(taps.tap(a, 0, world, 300), 'select');
  assert.equal(taps.tap(a, 0, world, 500), 'center');
  assert.equal(taps.tap(a, 0, world, 600), 'center');
  assert.equal(taps.tap(b, 0, world, 700), 'select');
  assert.equal(taps.tap(b, 1, world, 800), 'select');
});

test('six stable numbers load old saves, empty slots, dead members and passengers', () => {
  assert.deepEqual(emptyGroups(), [null,null,null,null,null,null]);
  assert.deepEqual(livingGroups([[7],[1]], world), [[7],[1],null,null,null,null]);
  const loaded = livingGroups([[3],[2],null,[1],[6],[7],[3],[6],[1]], world);
  assert.deepEqual(loaded, [[3],null,null,[1],[6],[7]]);
  assert.deepEqual(livingGroups(loaded, {...world, sheltered:[]}), [[3],null,null,[1],[6],null]);
});

test('box adds fresh members up to nine, preserves order and ignores enemies, duplicates and empty space', () => {
  const units = [...world.units, ...Array.from({length:10}, (_, i) => unit(i + 10))];
  const w = {...world, units, selection:[3,1]};
  assert.deepEqual(boxSelection(w, []), [3,1]);
  assert.deepEqual(boxSelection(w, units.slice(0,6)), [3,1]);
  const full = boxSelection(w, units);
  assert.deepEqual(full, [3,1,10,11,12,13,14,15,16]);
  assert.deepEqual(boxSelection(w, units.slice(-2), full), full);
  assert.deepEqual(boxSelection({...w, selection:[]}, units.slice(-2), [3,1]), [3,1,18,19]);
  assert.deepEqual(boxSelection(w, [units[1]], []), [2]);
  assert.deepEqual(w.selection, [3,1]);
});

test('building boxes accumulate separately and a fresh mixed box prioritizes mobile units', () => {
  const other = unit(8, {building:true, rectSelectable:false});
  const w = {...world, units:[...world.units, other]};
  assert.deepEqual(boxSelection(w, [other], [6]), [6,8]);
  assert.deepEqual(boxSelection(w, [other]), [1,3]);
  assert.deepEqual(boxSelection(w, [w.units[0],other], []), [1]);
  assert.deepEqual(boxSelection(w, [w.units[0]], [6]), [1]);
});

test('a box with friendly troops replaces all selected buildings and starts a new party', () => {
  const buildings = Array.from({length:9}, (_, i) => unit(10+i, {building:true, rectSelectable:false}));
  const w = {...world, units:[...world.units, ...buildings], selection:buildings.map(u => u.id)};
  const [first, enemy, second, dying, dead] = w.units;
  assert.deepEqual(boxSelection(w, [enemy, dying, dead]), w.selection);
  const party = boxSelection(w, [buildings[0], second, enemy, first, second, buildings[1]]);
  assert.deepEqual(party, [3,1]);
  assert.deepEqual(boxSelection(w, [buildings[1]], party), [3,1]);
  assert.deepEqual(boxSelection(w, [first], boxSelection(w, [second])), [3,1]);
  assert.deepEqual(w.selection, buildings.map(u => u.id));
});

test('double tap removes just the tapped member, including the last member and after a delayed tap', () => {
  const first = world.units[0];
  assert.deepEqual(toggleUnitSelection(world, first), [3]);
  const isolated = {...world, selection:[1]};
  assert.deepEqual(toggleUnitSelection(isolated, first, world.selection), [3]);
  assert.deepEqual(toggleUnitSelection(isolated, first), []);
  assert.deepEqual(world.selection, [1,3]);
});

test('double tap on an unselected friendly unit still adds it without displacing a full party', () => {
  const units = Array.from({length:10}, (_, i) => unit(i+1));
  const full = units.slice(0,9).map(u => u.id);
  const w = {...world, units, selection:[10]};
  assert.deepEqual(toggleUnitSelection(w, units[9], [1,3]), [1,3,10]);
  assert.deepEqual(toggleUnitSelection(w, units[9], full), full);
});

test('hold adds only nearby visible friends of the selected type, even after a delayed first tap', () => {
  const soldier = (id, tileX, extra) => unit(id, {kind:1, tileX, tileY:2, x:tileX * 32, ...extra});
  const leader = soldier(1, 3);
  const units = [leader, soldier(2, 2, {kind:3}), soldier(3, 6), soldier(4, 5, {owner:0}),
    soldier(5, 4, {dying:true}), soldier(6, 7, {kind:3}), soldier(7, 1), soldier(8, 5),
    soldier(9, 4), soldier(10, 9), soldier(11, 4, {rectSelectable:false})];
  const w = {player:1, tileSize:32, units, selection:[2,1,8]};
  const view = {visibleGlobal:{x:64,y:0}, width:224, height:200};
  const expected = [2,1,8,9,3];
  assert.deepEqual(nearbySelection(w, leader, view), expected);
  assert.deepEqual(nearbySelection({...w, selection:[1]}, leader, view, w.selection), expected);
  assert.deepEqual(nearbySelection(w, leader, view, expected), expected);
  assert.deepEqual(w.selection, [2,1,8]);
});

test('hold fills the last free place with the nearest member and never displaces a full party', () => {
  const units = Array.from({length:11}, (_, i) => unit(i+1, {tileX:i, tileY:2, x:i*32, kind:1}));
  const w = {player:1, tileSize:32, units, selection:[11,1,2,3,4,5,6,7]};
  const view = {visibleGlobal:{x:0,y:0}, width:448, height:320};
  const full = nearbySelection(w, units[10], view);
  assert.deepEqual(full, [...w.selection, 10]);
  assert.deepEqual(nearbySelection(w, units[0], view, full), full);
});
