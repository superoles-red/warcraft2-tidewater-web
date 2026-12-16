import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMusicFade} from '../play/music-fade.js';

function media() {
  return Object.assign(new EventTarget(), {
    duration: 120, currentTime: 0, paused: false, seeking: false, ended: false,
    playbackRate: 1, readyState: 4, HAVE_FUTURE_DATA: 3,
  });
}

function mixer() {
  const events = [];
  const stage = {
    context: {currentTime: 10},
    gain: {
      cancelScheduledValues() { events.length = 0; },
      setValueAtTime(value, time) { events.push(['set', value, time]); },
      linearRampToValueAtTime(value, time) { events.push(['ramp', value, time]); },
    },
  };
  return {events, stage};
}

test('a battle track fades in, holds full gain and ramps to zero at its end even at low volume', () => {
  const player = media();
  const {stage, events} = mixer();
  createMusicFade(player, stage, () => .01).chain(true);
  assert.deepEqual(events[0], ['set', 0, 10]);
  assert.ok(events.some(([op, value, time]) => op === 'ramp' && value === 1 && time === 12.5));
  assert.ok(events.some(([op, value, time]) => op === 'set' && value === 1 && time === 123));
  assert.deepEqual(events.at(-1), ['ramp', 0, 130]);
  for (const [, value, time] of events.slice(1, -1)) {
    assert.ok(value > 0 && value <= 1 && time < 130);
  }
});

test('a pause freezes the fade and playback resumes at the correct gain and rate', () => {
  const player = media();
  const {stage, events} = mixer();
  createMusicFade(player, stage, () => .6).chain(true);
  player.currentTime = 116.5;
  player.paused = true;
  player.dispatchEvent(new Event('pause'));
  assert.deepEqual(events, [['set', .25, 10]]);
  stage.context.currentTime = 30;
  player.paused = false;
  player.playbackRate = 2;
  player.dispatchEvent(new Event('playing'));
  assert.deepEqual(events[0], ['set', .25, 30]);
  assert.deepEqual(events.at(-1), ['ramp', 0, 31.75]);
});

test('native playback follows the same fades, while single-track loops retain their volume', () => {
  const player = media();
  const fade = createMusicFade(player, null, () => .4);
  fade.chain(true);
  for (const [time, volume] of [[0, 0], [1.25, .2], [40, .4], [116.5, .1], [120, 0]]) {
    player.currentTime = time;
    player.dispatchEvent(new Event('timeupdate'));
    assert.equal(player.volume, volume);
    assert.equal(player.muted, !volume);
  }
  fade.chain(false);
  assert.equal(player.volume, .4);
  assert.equal(player.muted, false);
});
