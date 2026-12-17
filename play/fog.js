// Shape c occupies 1024 contiguous bytes in VR4, unlike terrain minitiles.
// A zero shape pixel is transparent. A fogged even pixel is opaque black.
export function fogPixels(visible, explored, shapes, palette) {
  const pixels = new Uint8ClampedArray(32 * 32 * 4);
  if (visible === 0) return pixels;
  for (let i = 0; i < 1024; i++) {
    const even = ((i + (i >> 5)) & 1) === 0;
    const pos = i * 4;
    if (visible === 16 && (explored === 16 || even)) {
      pixels[pos + 3] = 255;
      continue;
    }
    const grey = explored > 0 && explored < 16 ? shapes[explored * 1024 + i] : 0;
    const index = grey || (even && visible < 16 ? shapes[visible * 1024 + i] : 0);
    if (index) {
      pixels.set(palette[index], pos);
      pixels[pos + 3] = 255;
    }
  }
  return pixels;
}
