import {cyclePixels} from './palette-cycles.js';

// The HUD and the battlefield share one palette clock. Cached frames keep
// their original tint, and only animated pixels change on later draws.
export function frameColours({palette, cycling}, cycles) {
  const cache = new Map();
  const activeIcons = new Map();
  // Portraits in the UI atlas use expanded 6-bit VGA colours.
  const uiPalette = palette.map(rgb => rgb.map(n => n | (n >> 6)));

  function refresh(entry, colours) {
    if (entry.indices && entry.revision !== cycles.revision) {
      cyclePixels(entry.image.data, entry.indices, colours, cycles);
      entry.ctx.putImageData(entry.image, 0, 0);
      entry.revision = cycles.revision;
    }
  }

  function trackIcon(canvas, id) {
    const indices = cycling.icons?.[id];
    if (!indices) return canvas;
    const ctx = canvas.getContext('2d');
    const entry = {ctx, indices, image:ctx.getImageData(0, 0, canvas.width, canvas.height)};
    refresh(entry, uiPalette);
    activeIcons.set(canvas, entry);
    return canvas;
  }

  function refreshIcons() {
    for (const [canvas, entry] of activeIcons) {
      if (!canvas.isConnected) activeIcons.delete(canvas);
      else refresh(entry, uiPalette);
    }
  }

  function frame(source, rect, sheet, number, team, colour) {
    const [x,y,w,h] = rect;
    const indices = cycling[sheet]?.[number];
    if (!indices && !team) return [source,x,y];
    const key = sheet + '/' + number + '/' + (team ? colour : '');
    let entry = cache.get(key);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(source, x,y,w,h, 0,0,w,h);
      const image = ctx.getImageData(0,0,w,h);
      const rgba = image.data;
      let tinted = false;
      if (team) {
        for (let i = 0; i < rgba.length; i += 4) {
          const shade = rgba[i+2];
          if (rgba[i] !== 1 || rgba[i+1] !== 255 || shade > 3 || !rgba[i+3]) continue;
          rgba.set(team[shade], i);
          tinted = true;
        }
      }
      if (indices) entry = {canvas, ctx, image, indices};
      else if (tinted) {
        ctx.putImageData(image, 0, 0);
        entry = {canvas};
      } else entry = {};
      cache.set(key, entry);
      if (cache.size > 320) cache.delete(cache.keys().next().value);
    }
    refresh(entry, palette);
    return entry.canvas ? [entry.canvas,0,0] : [source,x,y];
  }
  return {frame, trackIcon, refreshIcons};
}
