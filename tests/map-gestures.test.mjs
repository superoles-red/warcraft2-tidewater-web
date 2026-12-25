import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../play/lib/dune-controls.js';

function controls(state = {}, input = {}) {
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
    ...input,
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

test('a touch box recovers the pre-tap selection only if the first tap already took effect', () => {
  for (const committed of [true,false]) {
    let timer, remembered = 0;
    const {machine, calls} = controls({}, {
      retainsTouchSelection: () => true,
      rememberTouchSelection: () => { remembered++; },
      schedule: callback => { timer = callback; return 1; },
      clearSchedule: () => { timer = null; },
    });
    const first = press(42, 42, 'touch');
    machine.down(first);
    machine.up({...first, timeStamp:35});
    if (committed) timer();
    // Beyond the double-tap radius but still within the box gesture radius.
    machine.down({...press(75, 42, 'touch'), timeStamp:committed ? 210 : 65});
    machine.up({...press(110, 112, 'touch'), timeStamp:255});
    assert.equal(remembered, Number(committed));
    const buttons = calls.filter(([type]) => type === 'button');
    assert.deepEqual(buttons.at(-2), ['button',1,0,90,24,committed]);
    assert.deepEqual(buttons.at(-1), ['button',0,0,160,164]);
  }
});

test('holding a selected unit recruits neighbors by its original ID and consumes release even if it moves', () => {
  for (const type of ['touch', undefined]) {
    let timer, id = 0;
    const held = [];
    const {machine, calls} = controls({}, {
      selectedUnitAt(point) { assert.deepEqual(point, {x:30,y:40}); return id; },
      unitHoldMs:550,
      selectNearbyUnits: (...args) => held.push(args),
      schedule(callback, ms) { assert.equal(ms, 550); timer = callback; return 1; },
    });
    machine.down(press(45, 50, type));
    id = 2;
    timer();
    machine.up(press(93, 55, type));
    assert.deepEqual(held, [[0, false]]);
    assert.deepEqual(calls, []);
    assert.equal(machine.active, false);
  }
});

test('two touch presses on the same unit toggle it unless the second press is held', () => {
  for (const committed of [false, true]) for (const hold of [false, true]) {
    let timer;
    const actions = [];
    const {machine, calls} = controls({}, {
      retainsTouchSelection: () => true,
      rememberTouchSelection: () => actions.push('remember'),
      touchTapHit: () => ({id:7, direct:true}),
      selectedUnitAt: () => 7,
      unitHoldMs:550,
      selectNearbyUnits(id, restore) { actions.push(['extend', id, restore]); },
      handleSameUnitDoubleTap(id, point, restore, direct) {
        assert.equal(direct, true);
        actions.push(['toggle', id, restore]);
        return true;
      },
      schedule(callback) { timer = callback; return callback; },
      clearSchedule(callback) { if (timer === callback) timer = null; },
    });
    const tap = press(45, 50, 'touch');
    machine.down(tap);
    machine.up(tap);
    if (committed) timer();
    const second = {...tap, timeStamp:committed ? 175 : 55};
    machine.down(second);
    if (hold) timer();
    machine.up(second);
    assert.deepEqual(actions, [...(committed ? ['remember'] : []), [hold ? 'extend' : 'toggle', 7, committed]]);
    assert.equal(calls.filter(([type]) => type === 'button').length, committed ? 2 : 0);
  }
});

test('drag, cancellation and short clicks disarm the hold, targeting never arms it', () => {
  for (const action of ['pan','cancel','tap','placement','target','secondary','padding']) {
    let timer;
    const {machine} = controls({buildingPending:action === 'placement', targetPending:action === 'target'}, {
      selectedUnitAt: () => 3, unitHoldMs:550,
      selectNearbyUnits: () => assert.fail(action),
      schedule(callback) { timer = callback; return 1; },
      clearSchedule() { timer = null; },
    });
    const start = {...press(action === 'padding' ? 18 : 45, 50), button:action === 'secondary' ? 2 : 0};
    machine.down(start);
    assert.equal(!!timer, ['pan','cancel','tap'].includes(action));
    const stale = timer;
    if (action === 'pan') machine.move(press(80, 50));
    else if (action === 'cancel') machine.cancel();
    else machine.up(start);
    assert.ok(!timer);
    stale?.();
    machine.cancel();
  }
});

test('a native double-click restores the pre-click party only for a previously selected unit', () => {
  for (const id of [0, undefined]) {
    const saved = [], doubles = [];
    const {machine, calls} = controls({}, {
      retainsTouchSelection: () => true,
      selectedUnitAt: () => id, unitHoldMs:550,
      rememberTouchSelection: () => saved.push(id),
      handleSameUnitDoubleTap(...args) { doubles.push(args); return true; },
    });
    for (const detail of [1,2]) {
      const click = {...press(45, 50), detail};
      machine.down(click);
      machine.up(click);
    }
    assert.deepEqual(saved, id == null ? [] : [id]);
    assert.deepEqual(doubles, id == null ? [] : [[id, {x:30,y:40}, true]]);
    assert.equal(calls.filter(([name]) => name === 'button').length, id == null ? 4 : 2);
  }
});
