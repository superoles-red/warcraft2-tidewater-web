import test from 'node:test';
import assert from 'node:assert/strict';
import {groupSelected, groupSelection, groupTaps, livingGroups, recallGroup} from '../play/control-groups.js';
import {sameUnits} from '../play/map-renderer.js';

const unit = (id, extra) => ({id, x:32, y:64, width:32, height:32, hp:60, owner:1, ...extra});
const world = {
  player:1, selection:[1, 3],
  units:[unit(1), unit(2, {owner:0}), unit(3, {x:96}), unit(4, {dying:true}), unit(5, {hp:0}),
    unit(6, {building:true, width:128, height:128})],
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

test('only the last loss closes a slot, keeping preset order and other identities', () => {
  const groups = [[1,3,4], [2], [5], [6], [7], [1,2]];
  const live = livingGroups(groups, world);
  assert.deepEqual(live, [[1,3], [6], [7], [1]]);
  assert.equal(live[1], groups[3]);
  assert.equal(livingGroups(live, world), live);
  assert.deepEqual(groups[0], [1,3,4]);
  assert.deepEqual(livingGroups(undefined, world), []);
  assert.deepEqual(livingGroups([null, [1,1], ...Array(12).fill([3])], world), [[1], ...Array(7).fill([3])]);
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

test('a double tap requests disband only on the same preset and number', () => {
  const taps = groupTaps(), a = [1,3], b = [6];
  assert.equal(taps.tap(b, 1, world, 0), 'select');
  assert.equal(taps.tap(b, 1, {...world, selection:[6]}, 200), 'disband');
  assert.equal(taps.tap(a, 0, world, 300), 'center');
  assert.equal(taps.tap(a, 0, world, 500), 'disband');
  assert.equal(taps.tap(a, 0, world, 600), 'center');
  assert.equal(taps.tap(b, 0, world, 700), 'select');
  assert.equal(taps.tap(b, 1, world, 800), 'select');
});
