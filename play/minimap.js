// The engine supplies exactly one 128 × 128 indexed image on each native
// redraw. Palette turns may recolour that image without refreshing contacts.
const size = 128;
export const miniTile = (pixel, width) => Math.floor(Math.max(0, Math.min(127, Math.floor(pixel))) * width / size);

export function viewBox(view, width, tile) {
  const pos = value => Math.floor(Math.floor(value / tile) * size / width);
  // On a 96-tile map the native outline includes its final pixel.
  const span = value => Math.max(1, width === 96 ?
    Math.floor((4 * value / tile + 3) / 3) : Math.round(value / tile * size / width));
  return [pos(view.visibleGlobal.x), pos(view.visibleGlobal.y), span(view.width), span(view.height)];
}

export function createMinimap(canvas, width, tile, palette, cycles) {
  const context = canvas.getContext('2d');
  canvas.width = canvas.height = size;
  const image = context.createImageData(size, size);
  const pixels = image.data;
  let indices, box, dirty = false, moved = false, marked = false;
  function update(next, turn) {
    if (next && next !== indices) {
      indices = next;
      marked = indices.includes(3);
      moved = true;
    }
    const changed = moved || turn.water || (marked && turn.attack);
    dirty ||= changed;
    return changed;
  }
  function draw(view) {
    if (!indices) return;
    const next = viewBox(view, width, tile);
    if (moved || !box || box[2] !== next[2] || box[3] !== next[3]) {
      box = next;
      moved = false;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    const mark = cycles.mark === '#f00' ? [255,0,0] : cycles.mark === '#0f0' ? [0,255,0] : [0,0,255];
    for (let i = 0; i < indices.length; ++i) {
      const index = indices[i];
      const rgb = index === 3 ? mark : cycles.rgb(palette, index);
      pixels[4*i] = rgb[0];
      pixels[4*i+1] = rgb[1];
      pixels[4*i+2] = rgb[2];
      pixels[4*i+3] = 255;
    }
    context.putImageData(image, 0, 0);
    const [x, y, w, h] = box;
    context.fillStyle = 'rgb(' + palette[246].join(',') + ')';
    context.fillRect(x,y,w,1);
    context.fillRect(x,y+h-1,w,1);
    context.fillRect(x,y,1,h);
    context.fillRect(x+w-1,y,1,h);
  }
  return {draw, update};
}
