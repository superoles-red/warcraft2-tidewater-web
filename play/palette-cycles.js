// Real-time palette steps. A due cycle also advances nearby countdowns.
// Keep the sprite-water clock running even when only terrain is on screen.
export function createCycles(terrain, winter) {
  const periods = [terrain[0][2], terrain[1][2], 20, ...(winter ? [20] : []), 8, 1];
  const remaining = [...periods];
  const mark = periods.length - 2, placement = mark + 1;
  let remainder = 0, turns = 0, pulse = 0;
  const indices = Uint8Array.from({length:256}, (_, i) => i);
  function advance(milliseconds, placing) {
    remainder += Math.min(milliseconds, 200);
    let water = false, attack = false, blocked = false;
    const count = placing ? periods.length : placement;
    while (remainder >= 20) {
      remainder -= 20;
      const due = remaining.some((n, i) => i < count && n <= 1);
      for (let i = 0; i < count; ++i) {
        if (--remaining[i] > 2 || !due) continue;
        remaining[i] = periods[i] + 1;
        if (i < 2) {
          const [first, last] = terrain[i];
          const end = indices[last];
          indices.copyWithin(first + 1, first, last);
          indices[first] = end;
          water = true;
        } else if (i === mark) {
          ++turns;
          attack = true;
        } else if (i === placement) {
          pulse = (pulse + 1) % 32;
          blocked = true;
        }
      }
    }
    return {water, attack, blocked};
  }
  return {
    advance, indices,
    get mark() { return !turns ? '#00f' : turns % 2 ? '#0f0' : '#f00'; },
    get pulse() { return Math.min(pulse, 31 - pulse); },
  };
}
