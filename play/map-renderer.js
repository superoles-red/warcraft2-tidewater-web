import {frameColours} from './frame-colours.js';
import {fogPixels} from './fog.js';
import {createMinimap} from './minimap.js';
import {createCycles} from './palette-cycles.js';
import {createChunkCache} from './chunk-cache.js';

export async function readJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Can't load ${path}`);
  return response.json();
}

export async function readImage(path) {
  const image = new Image();
  image.src = path;
  await image.decode();
  return image;
}

function surface(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return {canvas, ctx};
}

function placementStamp(size, color) {
  const {canvas, ctx} = surface(size, size);
  const checker = surface(2, 2);
  checker.ctx.fillStyle = color;
  checker.ctx.fillRect(1, 0, 1, 1);
  checker.ctx.fillRect(0, 1, 1, 1);
  ctx.fillStyle = ctx.createPattern(checker.canvas, 'repeat');
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

export function eraDirectory(world) {
  const era = String(world.mission?.era || world.era || 'winter').toLowerCase();
  return './art/eras/' + (era === 'summer' ? 'forest' : era);
}

function indexedSprite(indices, size, palette) {
  const {canvas, ctx} = surface(size, size);
  const pixels = ctx.createImageData(size, size);
  indices.forEach((colour, index) => {
    if (!colour) return;
    pixels.data.set(palette[colour], index * 4);
    pixels.data[index * 4 + 3] = 255;
  });
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

const charmOffsets = [0, 16, 16, 32, 48];
const fireLift = [0, 0, 24, 20, 26];

export function sameUnits(previous, next) {
  if (previous === next) return true;
  return previous.length === next.length && next.every((unit, index) => {
    const old = previous[index];
    return old.id === unit.id && old.x === unit.x && old.y === unit.y &&
      old.drawRank === unit.drawRank && old.bob === unit.bob && old.air === unit.air &&
      old.charms === unit.charms && old.flash === unit.flash &&
      old.fire?.[0] === unit.fire?.[0] && old.fire?.[1] === unit.fire?.[1] &&
      old.frame === unit.frame && old.picture === unit.picture &&
      old.colour === unit.colour && old.owner === unit.owner && old.allied === unit.allied &&
      old.width === unit.width && old.height === unit.height &&
      old.boxWidth === unit.boxWidth && old.boxHeight === unit.boxHeight &&
      old.mirrored === unit.mirrored && old.carry === unit.carry && old.dying === unit.dying;
  });
}

const noBuildings = [];

export async function createMapRenderer(game, minimap, initialWorld, invalidate = () => {}, rescued = false) {
  const root = eraDirectory(initialWorld);
  const catalog = await readJson(root + '/sprites.json').then(atlas => ({atlas, source:root}))
    .catch(async error => {
      if (initialWorld.width !== 32 || root.split('/').at(-1) !== 'winter') throw error;
      return {atlas: await readJson('./art/sprites.json'), source:'./art'};
    });
  const {atlas, source} = catalog;
  const [tiles, fogCodes, previewTerrain, effectAtlas, effectImage] = await Promise.all([
    readImage(source + '/tiles.webp'),
    readJson('./art/fog-codes.json'),
    initialWorld.terrain ? null : readImage('./art/terrain.webp'),
    readJson('./art/effects.json'),
    readImage((source.endsWith('/forest') ? './art' : source) + '/effects.webp'),
  ]);
  const {palette, charms, shadow} = initialWorld.overlays;
  const icons = charms.map(frame => indexedSprite(frame, 16, palette));
  const airShadow = indexedSprite(shadow, 23, palette);
  const cycles = createCycles(initialWorld.overlays.cycles, root.split('/').at(-1), rescued);
  const frames = frameColours(initialWorld.overlays, cycles);
  const water = new Map(initialWorld.overlays.water.map(([id, pixels]) =>
    [id, {indices:Uint8Array.from(pixels), revision:-1}]));
  let tide = 0;
  const tile = initialWorld.tileSize;
  const mapWidth = initialWorld.width, mapHeight = initialWorld.height;
  const width = mapWidth * tile, height = mapHeight * tile;
  const tileColumns = tiles.width / tile;
  const cells = initialWorld.terrain ? Uint16Array.from(initialWorld.terrain) : null;
  if (cells && cells.length !== mapWidth * mapHeight) throw new Error('Invalid terrain for this mission.');
  const shapes = Uint8Array.from(initialWorld.overlays.fog);
  const mini = createMinimap(minimap, mapWidth, tile, palette, cycles);
  const ctx = game.getContext('2d', {alpha: false});
  const fogStamps = new Map();
  const fogShown = new Int16Array(mapWidth * mapHeight).fill(-1);
  const chunkTiles = 8;
  const chunkSize = chunkTiles * tile;
  const chunkColumns = Math.ceil(mapWidth / chunkTiles);
  const chunkRows = Math.ceil(mapHeight / chunkTiles);
  const chunks = createChunkCache(chunkColumns, prepareChunk);
  const mapColour = key => 'rgb(' + atlas.mapColours[key].join(',') + ')';
  const ownSelection = mapColour('ownSelection');
  const otherSelection = mapColour('otherSelection');
  const alliedSelection = atlas.mapColours.alliedSelection ? mapColour('alliedSelection') : otherSelection;
  const placingBuilding = mapColour('placingBuilding');
  const buildableTile = placementStamp(tile, mapColour('buildableTile'));
  const blockedTiles = [
    [77,60,60], [89,65,65], [97,69,69], [109,69,69], [121,69,69], [134,69,69],
    [146,69,69], [158,65,65], [170,60,60], [182,56,56], [195,48,48], [207,40,40],
    [219,28,28], [231,20,20], [243,8,8], [255,0,0],
  ].map(rgb => placementStamp(tile, 'rgb(' + rgb.join(',') + ')'));
  const spritePages = new Map();
  const pageNames = atlas.pages || [atlas.image || 'sprites.webp'];
  let world = initialWorld;
  let unitOrder;
  let rememberedBuildings = initialWorld.rememberedBuildings ?? noBuildings;
  let painted;
  let paintRevision = 0;
  let fogArrays = [];
  let mapEffects = [];

  function loadPage(id) {
    if (!spritePages.has(id)) {
      const path = pageNames[id];
      const entry = {image:null};
      if (!path) return Promise.resolve(null);
      entry.loading = readImage(source + '/' + path).then(image => {
        entry.image = image;
        ++paintRevision;
        invalidate();
        return image;
      }).catch(() => null);
      spritePages.set(id, entry);
    }
    return spritePages.get(id).loading;
  }

  function spriteFrame(unit) {
    const carried = unit.carry && atlas.carriedSprites?.[`${unit.kind}:${unit.carry}`];
    const meta = carried || atlas.sprites[unit.picture];
    if (!meta) return null;
    const frames = meta.frames ?? meta.colours?.[unit.colour] ?? Object.values(meta.colours || {})[0];
    const rectangle = frames?.[unit.frame];
    if (!rectangle || rectangle[2] <= 0 || rectangle[3] <= 0) return null;
    return {rectangle, sheet:carried ? unit.kind + ':' + unit.carry : unit.picture,
      size:meta.size, page: rectangle[6] ?? 0,
      keyed: meta.frames != null && rectangle[7] !== 0};
  }

  await Promise.all([...new Set([...initialWorld.units, ...rememberedBuildings]
    .map(unit => spriteFrame(unit)?.page).filter(Number.isInteger))]
    .map(loadPage));

  function fogForTile(index) {
    const key = fogShown[index];
    if (key < 17) return null;
    if (!fogStamps.has(key)) {
      const stamp = surface(tile, tile);
      const pixels = fogPixels(Math.floor(key / 17), key % 17, shapes, palette);
      stamp.ctx.putImageData(new ImageData(pixels, tile, tile), 0, 0);
      fogStamps.set(key, stamp.canvas);
    }
    return fogStamps.get(key);
  }

  function paintTerrain(context, i, dx, dy, dw = tile, dh = tile) {
    if (cells) {
      const id = cells[i];
      context.drawImage(tiles, id % tileColumns * tile, Math.floor(id / tileColumns) * tile,
        tile, tile, dx, dy, dw, dh);
    } else {
      context.drawImage(previewTerrain, i % mapWidth * tile, Math.floor(i / mapWidth) * tile,
        tile, tile, dx, dy, dw, dh);
    }
  }

  // A shore tile often occurs hundreds of times. Recolour each distinct
  // pattern at most once per turn, only when its chunk is visible.
  function waterImage(pattern) {
    if (pattern.revision === tide) return pattern.canvas;
    if (!pattern.canvas) {
      Object.assign(pattern, surface(tile, tile));
      pattern.image = pattern.ctx.createImageData(tile, tile);
    }
    const rgba = pattern.image.data;
    for (let i = 0; i < pattern.indices.length; ++i) {
      const rgb = palette[cycles.indices[pattern.indices[i]]];
      rgba[i * 4] = rgb[0];
      rgba[i * 4 + 1] = rgb[1];
      rgba[i * 4 + 2] = rgb[2];
      rgba[i * 4 + 3] = 255;
    }
    pattern.ctx.putImageData(pattern.image, 0, 0);
    pattern.revision = tide;
    return pattern.canvas;
  }

  function paintTile(chunk, i, localX, localY, terrain, vision) {
    if (terrain) {
      const pattern = cells && water.get(cells[i]);
      if (pattern) {
        chunk.water.set(i, {pattern, localX, localY});
        chunk.terrain.ctx.drawImage(waterImage(pattern), localX, localY);
      } else {
        chunk.water.delete(i);
        paintTerrain(chunk.terrain.ctx, i, localX, localY);
      }
    }
    if (vision) {
      const fog = fogForTile(i);
      chunk.fog.ctx.clearRect(localX, localY, tile, tile);
      if (fog) chunk.fog.ctx.drawImage(fog, localX, localY);
    }
  }

  function refreshTile(index, terrain, vision) {
    const x = index % mapWidth, y = Math.floor(index / mapWidth);
    const c = chunks.get(Math.floor(x / chunkTiles), Math.floor(y / chunkTiles));
    if (c) paintTile(c, index, x % chunkTiles * tile, y % chunkTiles * tile, terrain, vision);
  }

  function prepareChunk(cx, cy, spare) {
    const w = Math.min(chunkTiles, mapWidth - cx * chunkTiles);
    const h = Math.min(chunkTiles, mapHeight - cy * chunkTiles);
    const reusable = spare && spare.terrain.canvas.width === w * tile && spare.terrain.canvas.height === h * tile;
    const result = reusable ? spare : {terrain: surface(w * tile, h * tile), fog: surface(w * tile, h * tile)};
    result.water = new Map();
    result.tide = tide;
    if (reusable) result.terrain.ctx.clearRect(0, 0, w * tile, h * tile);
    for (let j = 0; j < h; ++j) {
      for (let i = 0; i < w; ++i) {
        const index = (cy * chunkTiles + j) * mapWidth + cx * chunkTiles + i;
        paintTile(result, index, i * tile, j * tile, true, true);
      }
    }
    return result;
  }

  function updateFog(state) {
    if (state.demo || !state.visible || !state.explored ||
        (fogArrays[0] === state.visible && fogArrays[1] === state.explored)) return false;
    fogArrays = [state.visible, state.explored];
    let dirty = false;
    for (let index = 0; index < fogShown.length; ++index) {
      const key = fogCodes[state.visible[index]] * 17 + fogCodes[state.explored[index]];
      if (!Number.isFinite(key) || key === fogShown[index]) continue;
      dirty = true;
      fogShown[index] = key;
      refreshTile(index, false, true);
    }
    return dirty;
  }

  function applyTerrain(state) {
    let updated = false;
    for (const [x, y, id] of state.terrainChanges ?? []) {
      const index = y * mapWidth + x;
      if (cells) {
        if (cells[index] === id) continue;
        cells[index] = id;
      }
      refreshTile(index, true, false);
      updated = true;
    }
    return updated;
  }

  function updateMapEffects(state) {
    const next = state.effects ?? [];
    if (next.length === mapEffects.length && next.every((effect, i) => {
      const prev = mapEffects[i];
      return prev.kind === effect.kind && prev.x === effect.x && prev.y === effect.y &&
        prev.frame === effect.frame && prev.mirrored === effect.mirrored;
    })) return;
    mapEffects = next;
    ++paintRevision;
  }

  function drawFire(unit) {
    const [kind, index] = unit.fire;
    const sheet = effectAtlas[kind];
    const [sx, sy, w, h, ox, oy] = sheet.frames[index];
    const x = unit.x + (unit.width - sheet.size[0]) / 2 + ox;
    const y = unit.y + (unit.height - sheet.size[1]) / 2 + oy - (fireLift[unit.height / tile] ?? 0);
    ctx.drawImage(effectImage, sx, sy, w, h, x, y, w, h);
  }

  function drawCharms(unit, left, top, right, bottom) {
    const corner = unit.x + unit.width / 2 - Math.floor(unit.boxWidth / 2) - 1;
    const y = unit.y + unit.height / 2 - Math.floor(unit.boxHeight / 2) - 1;
    for (let frame = 0; frame < icons.length; frame++) {
      if (!(unit.charms & (1 << frame))) continue;
      const x = corner + charmOffsets[frame];
      if (x >= left && y >= top && x + 20 <= right && y + 20 <= bottom)
        ctx.drawImage(icons[frame], x, y);
    }
  }

  function drawMapEffects(view, groundMarkers) {
    const {x: left, y: top} = view.visibleGlobal;
    for (const effect of mapEffects) {
      if ((effect.kind === 0x1c) !== groundMarkers) continue;
      const sheet = effectAtlas[effect.kind], frame = sheet?.frames[effect.frame];
      if (!frame) continue;
      const [, , w, h, ox, oy] = frame;
      if (!w || !h) continue;
      const half = Math.floor(sheet.size[0] / 2);
      const x = effect.mirrored ? effect.x + half - w - ox : effect.x - half + ox;
      const y = effect.y + oy - Math.floor(sheet.size[1] / 2);
      if (x + w <= left || y + h <= top || x >= left + view.width || y >= top + view.height) continue;
      const [picture, px, py] = frames.frame(effectImage, frame, 'fx' + effect.kind, effect.frame);
      if (effect.mirrored) {
        ctx.save();
        ctx.translate(x + w, y);
        ctx.scale(-1, 1);
        ctx.drawImage(picture, px, py, w, h, 0, 0, w, h);
        ctx.restore();
      } else {
        ctx.drawImage(picture, px, py, w, h, x, y, w, h);
      }
    }
  }

  function update(state, elapsed = 0, placing = false) {
    const previousRevision = paintRevision;
    const turn = cycles.advance(elapsed, placing, state.ownerChanged);
    const miniChanged = mini.update(state.minimapPixels, turn);
    if (turn.sprites) {
      frames.refreshIcons();
      ++paintRevision;
    }
    if (turn.water && water.size) {
      ++tide;
      ++paintRevision;
    }
    if (turn.blocked) ++paintRevision;
    updateMapEffects(state);
    const terrainChanged = applyTerrain(state);
    const visionChanged = updateFog(state);
    const remembered = state.rememberedBuildings ?? noBuildings;
    if (!sameUnits(rememberedBuildings, remembered)) ++paintRevision;
    rememberedBuildings = remembered;
    if (!unitOrder || !sameUnits(world.units, state.units) ||
        world.selection.join(',') !== state.selection.join(',') || terrainChanged || visionChanged) {
      ++paintRevision;
      unitOrder = [...state.units].sort((a, b) => Number(!!a.air) - Number(!!b.air) || a.drawRank - b.drawRank);
    }
    world = state;
    return paintRevision !== previousRevision || miniChanged;
  }

  function drawUnit(unit) {
    const frame = spriteFrame(unit);
    if (!frame) return;
    const image = spritePages.get(frame.page)?.image;
    if (!image) { loadPage(frame.page); return; }
    const team = frame.keyed && atlas.teamColours?.[unit.colour];
    const [picture, sx, sy] = frames.frame(image, frame.rectangle, frame.sheet, unit.frame, team, unit.colour);
    const [, , w, h, offsetX, offsetY] = frame.rectangle;
    const x = unit.x + unit.width / 2;
    const y = unit.y + unit.height / 2 - Math.floor(frame.size[1] / 2) + offsetY - (unit.bob ?? 0);
    if (unit.mirrored) {
      ctx.save();
      ctx.translate(Math.round(x + frame.size[0] / 2 - offsetX), y);
      ctx.scale(-1, 1);
      ctx.drawImage(picture, sx, sy, w, h, 0, 0, w, h);
      ctx.restore();
    } else {
      ctx.drawImage(picture, sx, sy, w, h, Math.round(x - frame.size[0] / 2 + offsetX), y, w, h);
    }
  }

  function draw(view, rect, placement, selectBox, placing) {
    if (!view || rect.width < 1 || rect.height < 1) return;
    const ratio = Math.min(1.5, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(rect.width * ratio), pixelHeight = Math.round(rect.height * ratio);
    const left = view.visibleGlobal.x, top = view.visibleGlobal.y;
    const right = left + view.width, bottom = top + view.height;
    const key = [paintRevision, left, top, right, bottom, pixelWidth, pixelHeight, placing,
      placement?.x, placement?.y, placement?.valid, placement?.kind, placement?.width, placement?.height,
      placement?.blocked, selectBox?.x1, selectBox?.y1, selectBox?.x2, selectBox?.y2].join(':');
    if (painted !== key) {
      painted = key;
      if (game.width !== pixelWidth || game.height !== pixelHeight) {
        game.width = pixelWidth;
        game.height = pixelHeight;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, game.width, game.height);
      ctx.imageSmoothingEnabled = false;
      const scale = pixelWidth / view.width;
      ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
      const x = Math.max(0, left), y = Math.max(0, top);
      const w = Math.min(width, right) - x, h = Math.min(height, bottom) - y;
      if (w > 0 && h > 0) {
        const deviceX = value => Math.round((value - left) * scale);
        const deviceY = value => Math.round((value - top) * scale);
        const chunkAt = (image, x0, y0) => {
          const dx = deviceX(x0), dy = deviceY(y0);
          ctx.drawImage(image, dx, dy, deviceX(x0 + image.width) - dx, deviceY(y0 + image.height) - dy);
        };
        const visibleChunks = chunks.visible(Math.floor(x / chunkSize), Math.floor(y / chunkSize),
          Math.min(chunkColumns, Math.ceil(right / chunkSize)), Math.min(chunkRows, Math.ceil(bottom / chunkSize)));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        for (const {x, y, pair} of visibleChunks) {
          if (pair.tide !== tide) {
            for (const {pattern, localX, localY} of pair.water.values()) {
              pair.terrain.ctx.drawImage(waterImage(pattern), localX, localY);
            }
            pair.tide = tide;
          }
          chunkAt(pair.terrain.canvas, x * chunkSize, y * chunkSize);
        }
        ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
        const selected = new Set(world.selection);
        const onScreen = unit => unit.x + unit.width >= left - 64 && unit.x <= right + 64 &&
          unit.y + unit.height >= top - 64 && unit.y <= bottom + 64;
        function drawSelection(unit, colour) {
          const w = unit.boxWidth ?? unit.width, h = unit.boxHeight ?? unit.height;
          const x = unit.x + unit.width / 2 - Math.floor(w / 2) - 1;
          const y = unit.y + unit.height / 2 - Math.floor(h / 2) - 1;
          const l = deviceX(x), t = deviceY(y);
          const r = deviceX(x + w + 1), b = deviceY(y + h + 1);
          const upper = Math.max(1, deviceY(y + 1) - t);
          const lower = Math.max(1, b - deviceY(y + h));
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = colour;
          ctx.fillRect(l, t, r - l, upper);
          ctx.fillRect(l, b - lower, r - l, lower);
          ctx.fillRect(l, t, Math.max(1, deviceX(x + 1) - l), b - t);
          const edge = Math.max(1, r - deviceX(x + w));
          ctx.fillRect(r - edge, t, edge, b - t);
          ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
        }
        for (const unit of rememberedBuildings) {
          if (onScreen(unit)) drawUnit(unit);
        }
        // Building pictures are behind every unit. Their outlines and fires
        // share the ground pass, followed by the entire air pass.
        for (const unit of unitOrder) {
          if (unit.building && onScreen(unit)) drawUnit(unit);
        }
        for (const unit of unitOrder) {
          if (!onScreen(unit)) continue;
          if (unit.air) {
            ctx.drawImage(airShadow, unit.x + unit.width / 2 - 11,
              unit.y + unit.height / 2 + 42 + (unit.bob ?? 0) - 11);
          }
          const owned = unit.owner === world.player;
          if (unit.flash ? (unit.flash & 8) : selected.has(unit.id)) {
            drawSelection(unit, owned ? ownSelection : unit.allied ? alliedSelection : otherSelection);
          } else if (!unit.flash && placing && owned && unit.building && unit.hp > 0 && !unit.dying) {
            drawSelection(unit, placingBuilding);
          }
          if (!unit.building) drawUnit(unit);
          if (unit.fire) drawFire(unit);
          if (unit.charms) drawCharms(unit, left, top, right, bottom);
        }
        drawMapEffects(view, false);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        // At half scale nearest sampling would keep only one parity of
        // the checkerboard, losing the entire shade or turning it solid.
        ctx.imageSmoothingEnabled = scale < 1;
        for (const {x, y, pair} of visibleChunks) chunkAt(pair.fog.canvas, x * chunkSize, y * chunkSize);
        ctx.imageSmoothingEnabled = false;
        const line = Math.max(1, Math.round(ratio));
        const x0 = deviceX(x), y0 = deviceY(y);
        const x1 = deviceX(x + w), y1 = deviceY(y + h);
        ctx.fillStyle = '#fff';
        if (left <= .001) ctx.fillRect(x0, y0, line, y1 - y0);
        if (top <= .001) ctx.fillRect(x0, y0, x1 - x0, line);
        if (right >= width - .001) ctx.fillRect(x1 - line, y0, line, y1 - y0);
        if (bottom >= height - .001) ctx.fillRect(x0, y1 - line, x1 - x0, line);
        ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
      }
      if (placement) {
        const actorColour = world.playerColour ?? unitOrder.find(unit => unit.owner === world.player)?.colour ?? world.player;
        const x = placement.x * tile, y = placement.y * tile;
        const width = placement.width * tile, height = placement.height * tile;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.clip();
        drawUnit({
          picture: placement.kind, frame: 0, colour: actorColour,
          x, y, width, height,
        });
        ctx.restore();
        for (let j = 0; j < placement.height; ++j) {
          for (let i = 0; i < placement.width; ++i) {
            const blocked = placement.blocked?.[j * placement.width + i] ?? !placement.valid;
            const cx = (placement.x + i) * tile, cy = (placement.y + j) * tile;
            ctx.drawImage(blocked ? blockedTiles[cycles.pulse] : buildableTile, cx, cy);
          }
        }
      }
      drawMapEffects(view, true);
      if (selectBox) {
        ctx.strokeStyle = ownSelection;
        ctx.lineWidth = 1 / scale;
        ctx.strokeRect(selectBox.x1, selectBox.y1, selectBox.x2 - selectBox.x1, selectBox.y2 - selectBox.y1);
      }
    }
    mini.draw(view);
  }

  update(initialWorld);
  return {update, draw, trackIcon:frames.trackIcon, get rescued() { return cycles.rescued; }};
}
