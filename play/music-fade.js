// Battle tracks can end at full level. Keep their envelope independent of
// the volume slider so a quiet mix still gets the entire fade.
const fadeIn = 2.5;
const fadeOut = 7;
const steps = 24;

export function createMusicFade(player, stage, volume) {
  let chained = false;
  let anchor;

  function update(allowAdvance = true) {
    const level = volume();
    const position = player.currentTime;
    const duration = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : Infinity;
    const intro = Math.min(fadeIn, duration / 2);
    const outro = Math.min(fadeOut, duration / 2);
    const fadeStart = duration - outro;
    const scaleAt = time => {
      if (time < intro) {
        const fraction = time / intro;
        return fraction ** 2 * (3 - 2 * fraction);
      }
      if (time > fadeStart) return (Math.max(0, duration - time) / outro) ** 2;
      return 1;
    };
    const scale = !chained ? 1 : player.ended ? 0 : scaleAt(position);

    if (!stage) {
      player.volume = level * scale;
      player.muted = level * scale === 0;
      return;
    }

    const {context, gain} = stage;
    const now = context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(scale, now);
    anchor = undefined;
    if (!chained || !allowAdvance || player.ended || !level || player.paused || player.seeking ||
        player.readyState < player.HAVE_FUTURE_DATA || player.playbackRate <= 0) return;

    // Schedule on the audio clock. Linear segments can be cancelled and
    // resumed mid-fade after a pause, a seek or a decoder stall.
    const at = seconds => now + (seconds - position) / player.playbackRate;
    function ramp(start, end) {
      if (position >= end) return;
      const from = Math.max(position, start);
      if (from > position) gain.setValueAtTime(scaleAt(from), at(from));
      for (let i = 1; i <= steps; i++) {
        const time = from + (end - from) * i / steps;
        gain.linearRampToValueAtTime(scaleAt(time), at(time));
      }
    }
    ramp(0, intro);
    if (Number.isFinite(duration)) ramp(fadeStart, duration);
    anchor = {position, time:now, rate:player.playbackRate};
  }

  for (const event of ['playing', 'seeked', 'ratechange', 'durationchange', 'emptied'])
    player.addEventListener(event, () => update());
  for (const event of ['pause', 'seeking', 'waiting', 'ended'])
    player.addEventListener(event, () => update(false));
  player.addEventListener('timeupdate', () => {
    if (!chained) return;
    if (!stage || !anchor) {
      update();
      return;
    }
    if (player.currentTime > fadeIn + 1 && player.duration - player.currentTime > fadeOut + 1) return;
    // A media decoder can lag the audio clock briefly after a seek or interruption.
    const expected = anchor.position + (stage.context.currentTime - anchor.time) * anchor.rate;
    if (Math.abs(expected - player.currentTime) > .08) update();
  });

  return {
    update,
    chain(enabled) {
      chained = enabled;
      update();
    },
  };
}
