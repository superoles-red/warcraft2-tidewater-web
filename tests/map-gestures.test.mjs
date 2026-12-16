import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../play/lib/dune-controls.js';

function controls(state = {}) {
  const calls = [];
  const record = name => (...args) => calls.push([name, ...args]);
  const machine = globalThis.WarcraftDuneControls.createGestureMachine({
    commandSelectionV15: true, explicitBuildingPlacement: true,
    state: () => ({inGame: true, modal: false, ...state}),
    getNativeGeometry: () => ({width: 200, height: 200, world: {left: 0, top: 0, right: 200, bottom: 200}}),
    clientToNativePoint({clientX, clientY}) {
      const x = (clientX - 30) * 2, y = (clientY - 30) * 2;
      return {x, y, pixelsPerCssPixel: 2, padding: x < 0 || x >= 200 || y < 0 || y >= 200};
    },
    panPixels: record('pan'), panTiles: record('tiles'), endPan: record('end'),
    nativeMove: record('move'), nativeButton: record('button'), clearSelection: record('clear'),
    buildingWorldPoint: (x, y) => ({x, y}), getBuildingContext: () => 'build',
    previewBuilding: record('preview'), requestActionCancellation: record('cancel'),
  }, () => ({top: 0, left: 0, width: 160, height: 160})).enable();
  return {machine, calls};
}

const press = (clientX, clientY, pointerType) => ({clientX, clientY, pointerType, button: 0, timeStamp: 10});

test('drags from all four margins pan across the map edge without acting on a tile', () => {
  for (const state of [{}, {buildingPending: true}, {targetPending: true}]) {
    for (const type of ['touch', 'pen', undefined]) { // Desktop mousedown has no pointerType.
      for (const [x, y] of [[10,80], [150,80], [80,10], [80,150]]) {
        const {machine, calls} = controls(state);
        const start = press(x, y, type);
        assert.ok(machine.canStart(start));
        assert.ok(machine.down(start));
        machine.up({...press(80, 80, type), timeStamp: 60});
        assert.deepEqual(calls, [['pan', -(80-x)*2, -(80-y)*2, 60], ['end', 60]]);
        assert.equal(machine.active, false);
      }
    }
  }
});

test('a short margin tap ending on a tile cannot submit a target or change a building preview', () => {
  for (const state of [{}, {buildingPending: true}, {targetPending: true}]) {
    for (const type of ['touch', 'pen', undefined]) {
      const {machine, calls} = controls(state);
      assert.ok(machine.down(press(28, 50, type)));
      machine.up(press(31, 50, type));
      assert.deepEqual(calls, []);
    }
  }
});

test('margin panning respects dialogs and secondary buttons, and on-map placement still works', () => {
  const margin = press(15, 50, 'touch');
  assert.equal(controls({modal: true}).machine.down(margin), false);
  const {machine, calls} = controls({buildingPending: true});
  assert.equal(machine.down({...margin, button: 2}), false);
  machine.down(press(45, 50, 'touch'));
  machine.up(press(45, 50, 'touch'));
  assert.deepEqual(calls, [['preview', {x: 30, y: 40}]]);
});
