import test from 'node:test';
import assert from 'node:assert/strict';
import {groupSelection, groupTaps, livingGroups, recallGroup} from '../play/control-groups.js';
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

test('first tap selects, the next isolated tap centers, double taps never center', async () => {
  const calls = [], a = [1], b = [3];
  const taps = groupTaps((group, index) => calls.push([group, index]), 10);
  const wait = () => new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(taps.tap(a, 0, true, 0), 'select');
  await wait();
  assert.deepEqual(calls, []);
  assert.equal(taps.tap(a, 0, true, 15), 'center');
  await wait();
  assert.deepEqual(calls, [[a,0]]);
  assert.equal(taps.tap(a, 0, true, 50), 'select');
  assert.equal(taps.tap(a, 0, true, 56), 'disband');
  assert.equal(taps.tap(a, 0, true, 70), 'select');
  assert.equal(taps.tap(a, 0, true, 96), 'center');
  assert.equal(taps.tap(a, 0, true, 98), 'disband');
  assert.equal(taps.tap(a, 0, true, 110), 'select');
  assert.equal(taps.tap(b, 0, false, 112), 'select');
  assert.equal(taps.tap(b, 0, true, 130), 'center');
  taps.cancelPair();
  await wait();
  assert.equal(calls.length, 1);
});
