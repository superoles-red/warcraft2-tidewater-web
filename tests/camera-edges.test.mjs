import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// The camera modules are classic scripts loaded in this order by play/index.html.
const window = {innerWidth:393, innerHeight:852};
for (const name of ['presentation', 'smooth-camera', 'independent-camera-pilot']) {
  const source = readFileSync(new URL(`../play/lib/${name}.js`, import.meta.url), 'utf8');
  runInNewContext(source, {window, document:{}, URLSearchParams, performance});
}
const {mapEdgeRoom} = window.WarcraftPresentation;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} vs ${expected}`);

function setup(tiles = 64, fullWorld = true) {
  const size = tiles * 32;
  const geometry = {active:true, fullWorld, mapWidth:tiles, mapHeight:tiles, width:size, height:size,
    cameraX:0, cameraY:0, maxX:0, maxY:0, world:{left:0, top:0, right:size, bottom:size}};
  const fallback = window.WarcraftSmoothCamera.createCamera({panTiles:() => false});
  const camera = window.WarcraftIndependentCameraPilot.createCamera(fallback);
  let time = 0;
  const frame = (width = 393, height = 852, pinch) =>
    camera.frame(geometry, width, height, time += 16, null, mapEdgeRoom, pinch);
  function drag(sign, width, height) {
    camera.begin(time, 1);
    camera.move(sign * 5000, sign * 5000, time += 200);
    camera.end(time += 150);
    return frame(width, height);
  }
  function flick(dx, dy) {
    camera.begin(time, 1);
    camera.move(dx, dy, time += 20);
    camera.end(time);
    for (let i = 0; i < 150 && camera.active; i++) frame();
    assert.ok(!camera.active);
    return frame();
  }
  return {camera, size, frame, drag, flick};
}

test('pan limits are symmetric and leave at least two tiles visible after rotation and zoom', () => {
  const {frame, drag, size} = setup();
  for (const [w,h] of [[393,852], [852,393], [320,568], [1024,1024]]) {
    for (const factor of [2, .5]) {
      const view = frame(w,h,{factor});
      const x = Math.min(12 * 32, view.width - 64), y = Math.min(25 * 32, view.height - 64);
      const start = drag(-1,w,h), end = drag(1,w,h);
      close(start.left, -x);
      close(start.top, -y);
      close(end.left + view.width - size, x);
      close(end.top + view.height - size, y);
    }
  }
});

test('momentum alone cannot hide the edge and a deliberate drag beyond center stays put', () => {
  const {frame, camera, size, flick} = setup();
  const {width,height} = frame();
  for (const sign of [-1,1]) {
    const edge = sign < 0 ? 0 : size;
    camera.centerOn(edge, edge, {useEdgeRoom:false});
    const coast = flick(80 * sign, 80 * sign);
    close(coast.left, edge - width / 2);
    close(coast.top, edge - height / 2);
    const farther = flick(60 * sign, 60 * sign);
    close(farther.left, coast.left + 60 * sign);
    close(farther.top, coast.top + 60 * sign);
    const back = flick(-50 * sign, -50 * sign);
    assert.ok((back.left - coast.left) * sign < 0);
    assert.ok((back.top - coast.top) * sign < 0);
  }
});

test('small maps keep the original zoom range and can center a party at either edge', () => {
  const {camera, size, frame} = setup(32);
  const first = frame();
  close(first.height, 896);
  for (const y of [16, size - 16]) {
    camera.centerOn(size / 2, y, {useEdgeRoom:true});
    close(frame().top + first.height / 2, y);
  }
  camera.centerOn(size / 2, size, {useEdgeRoom:false});
  close(frame().top + first.height, size);
  close(frame(393,852,{factor:.1}).height, size + 2 * 10 * 32);
});

test('the fallback camera uses the same limits at real map edges', () => {
  const {camera, frame} = setup(64, false);
  frame(800,800);
  camera.centerOn(-5000,-5000,{useEdgeRoom:true});
  const view = frame(800,800);
  close(view.left, -12 * 32);
  close(view.top, -25 * 32);
});
