import test from 'node:test';
import assert from 'node:assert/strict';
import '../play/lib/dune-controls.js';

const touch = (x, y, timeStamp = 10) => ({
  clientX:x + 40, clientY:y + 40, pointerType:'touch', button:0, timeStamp,
});
const right = (x, y) => ({...touch(x,y), pointerType:undefined, button:2});

function setup(state = {}) {
  const events = [];
  const timers = new Map();
  function advance(ms) {
    for (const [callback, remaining] of timers) {
      if (ms < remaining) timers.set(callback, remaining - ms);
      else { timers.delete(callback); callback(); }
    }
  }
  const record = name => (...args) => events.push([name, ...args]);
  const machine = globalThis.WarcraftDuneControls.createGestureMachine({
    commandSelectionV15:true, explicitBuildingPlacement:true,
    state:() => ({inGame:true, modal:false, selectionCount:3, ...state}),
    getNativeGeometry:() => ({width:100, height:100, world:{left:0, top:0, right:100, bottom:100}}),
    clientToNativePoint({clientX,clientY}) {
      const x = clientX - 40, y = clientY - 40;
      return {x,y,pixelsPerCssPixel:1,padding:x < 0 || y < 0 || x >= 100 || y >= 100};
    },
    nativeMove:record('move'), nativeButton:record('button'), cancelPendingInput:record('discard'),
    panTiles:record('tiles'), panPixels:record('pan'), clearSelection:record('clear'),
    touchTapHit:record('hit'), handleSameUnitDoubleTap:record('double'),
    retainsTouchSelection:() => true, rememberTouchSelection:record('remember'),
    schedule(callback, ms) { timers.set(callback,ms); return callback; },
    clearSchedule:callback => timers.delete(callback),
  }, () => ({left:0, top:0, width:180, height:180})).enable();
  const tap = p => { machine.down(p); machine.up(p); };
  return {machine, events, tap, advance};
}

test('a lone tap in any margin clears the party once, without touching a border tile', () => {
  for (const [x,y] of [[-5,40],[105,40],[40,-5],[40,105],[-5,-5]]) {
    const {tap, events, advance} = setup();
    tap(touch(x,y));
    advance(299);
    assert.deepEqual(events, []);
    advance(1);
    advance(500);
    assert.deepEqual(events, [['clear']]);
  }
});

test('a pending margin tap cannot clear after cancellation or during another action', () => {
  for (const reason of ['cancel','targetPending','buildingPending','modal','empty']) {
    const state = {};
    const {tap, events, advance, machine} = setup(state);
    tap(touch(-10,50));
    if (reason === 'cancel') machine.cancel();
    else if (reason === 'empty') state.selectionCount = 0;
    else state[reason] = true;
    advance(310);
    assert.deepEqual(events, []);
  }
});

test('a left click in the margin clears immediately', () => {
  const {tap, events} = setup();
  tap({...touch(-10,50), pointerType:'mouse'});
  assert.deepEqual(events, [['clear']]);
});

test('tap then drag draws from the actual margin or corner and keeps the camera still', () => {
  for (const x of [-20,50,120]) for (const y of [-20,50,120]) {
    if (x === 50 && y === 50) continue;
    const {machine, events, tap, advance} = setup();
    tap(touch(x,y));
    advance(220);
    assert.deepEqual(events, []);
    machine.down(touch(x,y,230));
    advance(150);
    machine.move(touch(x+12,y,245));
    assert.equal(machine.debug().mode, 'box');
    assert.deepEqual(events.at(-1), ['move',x+12,y]);
    machine.up(touch(50,50,280));
    assert.deepEqual(events.filter(([op]) => op !== 'move'), [
      ['button',1,0,x,y,false], ['button',0,0,50,50],
    ]);
  }
});

test('right drag can span the map from one margin to another, a right click does nothing', () => {
  const {machine, events, tap} = setup();
  tap(right(-20,50));
  assert.deepEqual(events, []);
  assert.ok(machine.canStart(right(-20,20)));
  machine.down(right(-20,20));
  machine.up(right(120,80));
  assert.deepEqual(events.filter(([op]) => op === 'button'), [
    ['button',1,0,-20,20,false], ['button',0,0,120,80],
  ]);
});

test('empty, cancelled and retracted margin boxes never become edge clicks or orders', () => {
  for (const end of [null, touch(-5,90), touch(1,50)]) {
    const {machine, events, tap} = setup();
    tap(touch(-2,50));
    machine.down(touch(-2,50,50));
    machine.move(touch(60,80,80));
    if (end) machine.up(end);
    else machine.cancel();
    assert.deepEqual(events.at(-1), ['discard']);
    assert.equal(machine.active, false);
  }
});

test('margin taps never issue orders and cannot arm a box during targeting or placement', () => {
  for (const state of [{}, {targetPending:true}, {buildingPending:true}]) {
    const {machine, events, tap, advance} = setup(state);
    tap(touch(-20,50));
    tap(touch(-20,50,50));
    advance(350);
    assert.deepEqual(events, []);
    const pending = state.targetPending || state.buildingPending;
    if (pending) assert.equal(machine.canStart(right(-20,50)), false);
    machine.down(touch(-20,50,pending ? 110 : 400));
    machine.up(touch(40,60,440));
    assert.deepEqual(events, [['pan',-60,-10,440]]);
  }
});

test('a tap and drag can straddle the border without issuing a double-tap command', () => {
  const {machine, events, tap} = setup();
  tap(touch(-3,50));
  machine.down(touch(2,50,120));
  machine.up(touch(40,80,170));
  assert.deepEqual(events.filter(([op]) => op !== 'move'), [
    ['button',1,0,2,50,false], ['button',0,0,40,80],
  ]);
});
