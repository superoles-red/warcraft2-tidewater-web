// Palette changes are timed in real milliseconds, independently of battle
// speed. All active countdowns participate in a single readiness test.
const reds = [255,223,190,158,125,150,174,203,227,255];

export function createCycles(terrain, era, rescued = false) {
  const swamp = era === 'swamp';
  const circle = swamp ? 4 : 202;
  const ranges = [null, ...terrain, [240,244,20]];
  if (era === 'winter') ranges.push([205,207,20]);
  if (swamp) ranges.push([5,9,8]);
  const mark = ranges.length, placement = mark + 1;
  const periods = [4, ...ranges.slice(1).map(range => range[2]), 8, 1];
  const remaining = [...periods];
  const indices = Uint8Array.from({length:256}, (_, i) => i);
  let remainder = 0, turns = 0, pulse = 0, red = 0, revision = 0;
  let circleRGB;
  function advance(milliseconds, placing, ownerChanged = false) {
    rescued ||= ownerChanged;
    remainder += Math.min(milliseconds, 200);
    let water = false, sprites = false, attack = false, blocked = false;
    const firstActive = rescued ? 0 : 1;
    const count = placing ? periods.length : placement;
    while (remainder >= 20) {
      remainder -= 20;
      const due = remaining.some((n, i) => i >= firstActive && i < count && n <= 1);
      for (let i = firstActive; i < count; ++i) {
        if (--remaining[i] > 2 || !due) continue;
        remaining[i] = periods[i] + 1;
        if (i === 0) {
          red = (red + 1) % reds.length;
          circleRGB = [reds[red], 0, 0];
          sprites = true;
        } else if (i === mark) {
          ++turns;
          attack = true;
        } else if (i === placement) {
          pulse = (pulse + 1) % 32;
          blocked = true;
        } else {
          const [first, last] = ranges[i];
          const end = indices[last];
          indices.copyWithin(first + 1, first, last);
          indices[first] = end;
          if (i <= 2) water = true;
          else sprites = true;
        }
      }
    }
    if (sprites) ++revision;
    return {water, sprites, attack, blocked};
  }
  return {
    advance, indices,
    get rescued() { return rescued; },
    get revision() { return revision; },
    get mark() { return !turns ? '#00f' : turns % 2 ? '#0f0' : '#f00'; },
    get pulse() { return Math.min(pulse, 31 - pulse); },
    rgb(palette, index) {
      if (index === circle && circleRGB) return circleRGB;
      return palette[indices[index]];
    },
  };
}

// Only the indexed pixels are touched. In particular, the team tint and
// transparent parts of a frame survive any number of palette rotations.
export function cyclePixels(rgba, entries, palette, clock) {
  for (const entry of entries) {
    const offset = (entry >>> 8) * 4;
    const rgb = clock.rgb(palette, entry & 255);
    rgba[offset] = rgb[0];
    rgba[offset + 1] = rgb[1];
    rgba[offset + 2] = rgb[2];
  }
}
