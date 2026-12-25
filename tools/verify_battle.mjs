// Local integration test. No retail files are copied into the checkout.
// Run with node tools/verify_battle.mjs /path/to/installed/game
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createTidewater} from '../play/engine.js';
import {emptyGroups, livingGroups, recallGroup} from '../play/control-groups.js';

const directory = process.argv[2];
assert.ok(directory, 'Pass the directory containing War2Dat.mpq and War2Patch.mpq');
const request = await createTidewater(
  readFileSync(join(directory, 'War2Dat.mpq')), readFileSync(join(directory, 'War2Patch.mpq')),
  {wasmBytes:readFileSync(new URL('../play/tidewater_web.wasm', import.meta.url))});

// Make an empty 32x32 test arena in memory. The remote opponent keeps the
// scenario alive. The ALOW section gives casters all 18 usable spells.
function arena(orc, units) {
  const words = (...xs) => Buffer.from(Uint16Array.from(xs).buffer);
  const section = (tag, bytes) => Buffer.concat([Buffer.from(tag), words(bytes.length, 0), bytes]);
  const players = Buffer.alloc(16, 3);
  players[0] = 5;
  players[1] = 4;
  players[2] = players[15] = 2;
  const sides = Buffer.alloc(16);
  sides[0] = Number(orc);
  sides[1] = sides[2] = Number(!orc);
  const rules = new Uint32Array(96);
  rules.fill(0x7fffffff, 0, 16);
  rules.fill(0xffffb, 16, 48);
  rules.fill(0x7fffffff, 64, 80);
  const tiles = n => words(...Array(1024).fill(n));
  const stock = words(...Array(16).fill(8000));
  const army = [[3,3,74], [26,26,74,1], [25,26,2,1], ...units]
    .map(([x,y,kind,owner=0,data=0]) => words(x, y, kind + owner * 256, data));
  const pud = Buffer.concat([
    section('TYPE', Buffer.from('WAR2 MAP\0\0\x0a\xff\x01\x02\x03\x04', 'binary')),
    section('VER ', words(19)), section('DESC', Buffer.alloc(32)), section('OWNR', players),
    section('ERA ', words(0)), section('DIM ', words(32,32)), section('ALOW', Buffer.from(rules.buffer)),
    section('SIDE', sides), section('SGLD', stock), section('SLBR', stock), section('SOIL', stock),
    section('MTXM', tiles(0x50)), section('SQM ', tiles(0)), section('OILM', Buffer.alloc(1024)),
    section('REGM', tiles(1)), section('UNIT', Buffer.concat(army)),
  ]);
  return request({op:'loadScenario', title:'Test', id:'test', pud,
    options:{fixedStarts:true, opponents:1, seed:23, fog:false}});
}

const select = unit => request({op:'selectIds', ids:[unit.id]});
const step = (cycles = 1) => request({op:'step', cycles});
const at = (world, unit) => world.units.find(u => u.id === unit.id);
const aim = (action, target, spell) =>
  request({op:'target', action, x:target.x + 16, y:target.y + 16, spell});

// Order, caster, command icon, expected effects, persistent charm, created type.
const casts = [
  [38,12,106,[22]], [39,12,107,[9]], [41,12,110,[8]],
  [42,10,100,[3,4]], [43,10,101,[2,23]], [44,10,94,[22],4], [45,10,95,[22],8],
  [46,10,115,[22],0,57], [47,10,105,[5]],
  [48,13,111,[],0,45], [49,13,112,[22],1], [50,11,114,[22],0,55],
  [51,11,108,[10]], [52,11,104,[12]], [53,11,96,[22],2],
  [54,11,98,[22],16], [55,13,97,[11]], [56,11,103,[6]],
];

for (const [spell, kind, icon, effects, charm = 0, spawn] of casts) {
  // Exorcism needs undead. Death Coil needs a living non-allied victim.
  const victim = spell === 41 ? [14,12,11,2,1] : spell === 51 ? [14,12,2,15,1] : [14,12,0];
  let w = arena(spell >= 48, [[12,12,kind], victim, [16,11,0], [12,16,40], [13,17,58]]);
  assert.deepEqual(w.overlays.charms.map(f => f.length), Array(5).fill(256));
  assert.equal(w.overlays.shadow.length, 23 * 23);
  const caster = w.units.find(u => u.kind === kind && !u.owner);
  const target = w.units.find(u => u.tileX === 14);
  if (spell === 41) w = step(3);
  else for (let i = 0; i < (spell === 51 ? 1 : 9); i++) w = step(600);
  if (spell === 39 || spell === 50) {
    // Prepare a wounded unit or a fresh corpse using real combat.
    select(caster);
    aim('attack', target);
    for (let i = 0; i < 800; i++) {
      w = step();
      const unit = at(w, target);
      if (!unit || unit.dying || (spell === 39 && unit.hp < target.hp)) break;
    }
    if (spell === 50) w = step(100);
    else {
      request({op:'stop'});
      w = step(12);
    }
  }
  w = select(caster);
  const command = w.actions.find(a => (a.spell ?? a.kind) === spell);
  assert.ok(command?.enabled, 'Unavailable spell ' + spell);
  assert.equal(command.icon, icon);
  const mana = at(w, caster).mana;
  const startHP = at(w, target)?.hp;
  if (spell === 48) request({op:'cast', kind:spell});
  else aim('spell', target, spell);
  const seen = new Set();
  let status = 0, created = false, injured = false, paid = false, killed = false;
  for (let cycle = 0; cycle < 250; cycle++) {
    w = step();
    const current = at(w, target);
    status |= current?.charms ?? 0;
    injured ||= current?.hp < startHP;
    killed ||= !!current?.dying;
    paid ||= at(w, caster)?.mana < mana;
    created ||= w.units.some(u => u.kind === spawn);
    for (const e of w.effects ?? []) seen.add(e.kind);
  }
  assert.ok(paid && effects.every(k => seen.has(k)), command.label);
  assert.equal(status, charm, command.label);
  if (spawn) assert.ok(created, command.label);
  if (spell === 39) assert.ok(at(w, target).hp > startHP);
  if (spell === 51) assert.ok(killed);
  if ([41,43,47,52,54,56].includes(spell)) assert.ok(injured, command.label);
  console.log('OK', command.label, 'icon', icon);
}

// A direct right click and Attack should approach the same distant target,
// stop at firing range, and damage it. Bare ground is a move order.
for (const order of ['smart', 'attack', 'move']) {
  let w = arena(true, [[8,12,5], [17,8,58], [20,12,58,2]]);
  const catapult = w.units.find(u => u.kind === 5);
  const farm = w.units.find(u => u.owner === 2);
  select(catapult);
  if (order === 'attack') aim('attack', farm);
  else request({op:'smart', x:farm.x + (order === 'move' ? -4 : 16), y:farm.y + 16});
  w = step(15);
  assert.equal(at(w, catapult).order, order === 'move' ? 'moving' : 'attacking');
  if (order === 'move') continue;
  w = step(200);
  assert.equal(farm.tileX - at(w, catapult).tileX, 8);
  assert.ok(at(w, farm).hp < farm.hp);
}

// Friendly fire protection applies to automatic shots, not direct orders.
for (const [nearby, explicit] of [[false,false], [true,false], [true,true]]) {
  const w = arena(true, [[8,12,5], [14,12,2,2], ...(nearby ? [[14,13,58]] : [])]);
  if (explicit) {
    select(w.units.find(u => u.kind === 5));
    const enemy = w.units.find(u => u.owner === 2);
    request({op:'smart', x:enemy.x + 16, y:enemy.y + 16});
  }
  let fired = false;
  for (let cycle = 0; cycle < 50; cycle++) {
    if (step().effects?.some(e => e.kind === 13)) fired = true;
  }
  assert.equal(fired, !nearby || explicit);
}
console.log('OK catapult orders, range, damage and automatic friendly fire protection');

{
  let w = arena(true, [[12,12,13], [14,12,5], [16,11,0]]);
  for (let i = 0; i < 9; i++) w = step(600);
  const ogre = w.units.find(u => u.kind === 13);
  const catapult = w.units.find(u => u.kind === 5);
  select(ogre);
  aim('spell', catapult, 49);
  w = step(90);
  assert.equal(at(w, catapult).charms & 1, 0);
  assert.ok(at(w, ogre).mana >= ogre.mana);
  const grunt = w.units.find(u => u.kind === 1);
  aim('spell', grunt, 49);
  w = step(90);
  assert.equal(at(w, grunt).charms & 1, 1);
  assert.ok(at(w, ogre).mana < ogre.mana);
}
console.log('OK Bloodlust rejects a catapult without mana loss and affects a grunt');

for (const [kind, missile, last] of [[10,0,5], [11,10,5], [5,13,2], [56,27,2]]) {
  let w = arena(Boolean(kind % 2), [[8,13,kind], [12,13,58], [15,13,2]]);
  const target = w.units.find(u => u.tileX === 12);
  const worker = w.units.find(u => u.tileX === 15);
  select(w.units.find(u => u.tileX === 8));
  aim('attack', target);
  const frames = new Set(), fire = new Set(), stages = [];
  let repairing = false;
  for (let i = 0; i < (kind === 5 ? 3000 : 150); i++) {
    w = step();
    for (const e of w.effects ?? []) if (e.kind === missile) frames.add(Math.floor(e.frame / 5));
    const farm = at(w, target);
    const stage = farm.fire?.[0] ?? 0;
    if (stage !== stages.at(-1)) stages.push(stage);
    if (stage) fire.add(farm.fire.join('/'));
    if (kind !== 5) continue;
    assert.equal(stage, farm.hp < 200 ? 20 : farm.hp < 300 ? 19 : 0);
    if (farm.hp < 177 && !repairing) {
      request({op:'stop'});
      select(worker);
      aim('repair', target);
      repairing = true;
    }
    if (repairing && farm.hp === 400) break;
  }
  assert.deepEqual([...frames], Array.from({length:last + 1}, (_, i) => i));
  if (kind === 5) {
    assert.equal(fire.size, 16);
    assert.deepEqual(stages, [0,19,20,19,0]);
    assert.equal(at(w, target).hp, 400);
  }
}
console.log('OK all four projectile impacts, damage and full repair');

{
  let w = arena(false, [[10,8,2], [12,8,92,15,100], [9,14,0], [15,15,82], [12,19,76], [22,8,18], [18,8,4]]);
  const find = kind => w.units.find(u => u.kind === kind);
  const id = find(2).id;
  select(find(2));
  request({op:'smart', x:400, y:272});
  let hidden = false, returned = false;
  const groups = emptyGroups();
  groups[0] = [id];
  for (let n = 0; n < 400; n++) {
    w = step();
    assert.equal(livingGroups(groups, w), groups);
    if (w.sheltered?.some(([key]) => key === id)) {
      assert.deepEqual(recallGroup(groups[0], w), {ids:[], x:432, y:304});
      hidden = true;
    } else if (hidden) {
      assert.equal(find(2).carry, 'gold');
      assert.deepEqual(recallGroup(groups[0], w).ids, [id]);
      returned = true;
      break;
    }
  }
  assert.ok(returned);
  for (const [building, upgrade, unit, bonuses] of [
    [82,0,0,[0,2,0,0]], [76,4,18,[0,1,0,0]], [82,8,0,[2,2,0,0]], [82,22,4,[0,15,0,0]],
  ]) {
    select(find(building));
    request({op:'research', kind:upgrade});
    for (let i = 0; i < 5; i++) w = step(600);
    assert.deepEqual(find(unit).bonuses, bonuses);
  }
}
console.log('OK worker group during mining and four researched stat bonuses');

// A rune stays armed between the glyph's short flashes, even after Continue.
// Use the same line of travel for a ground unit, a dragon and a ship.
{
  const marks = w => (w.effects ?? []).filter(e => e.kind === 11);
  for (const [kind, hp, left] of [[1,10,4], [41,150,5], [29,50,3], [3,0,4], [null,null,3]]) {
    const units = kind ? [[18,12,kind]] : [[15,11,1], [16,12,1]];
    let w = arena(true, [[9,12,13], ...units]);
    const caster = w.units.find(u => u.kind === 13);
    const target = w.units.find(u => u.tileX === 18);
    for (let i = 0; i < 12; ++i) w = step(600);
    assert.equal(at(w, caster).mana, 255);
    const runes = select(caster).actions.find(a => a.spell === 55);
    assert.equal(runes.manaCost, 200);
    aim('spell', {x:15*32, y:12*32}, 55);
    const frames = [];
    for (let i = 0; i < 50; ++i) {
      w = step();
      const glyphs = marks(w);
      if (!glyphs.length) continue;
      if (!frames.length) {
        const tiles = glyphs.map(e => [e.x >> 5, e.y >> 5]);
        assert.deepEqual(tiles, [[15,12], ...(kind ? [[15,11],[16,12]] : []), [15,13],[14,12]]);
        assert.equal(at(w, caster).mana, 255 - 40 * tiles.length);
      }
      frames.push(glyphs[0].frame);
    }
    assert.equal(frames.join(''), '3222110001122233');
    assert.equal(marks(w).length, 0);
    const checkpoint = request({op:'saveCheckpoint'});
    if (target) {
      request({op:'restoreCheckpoint', checkpoint});
      select(target);
      const dest = kind === 1 || kind === 3 ? 16 : 14;
      request({op:'move', x:dest*32+16, y:12*32+16});
      let exploded = false;
      for (let i = 0; i < 210; i++) {
        w = step();
        exploded ||= !!w.effects?.some(e => e.kind === 23);
      }
      assert.equal(exploded, kind !== 41);
      if (hp) {
        assert.equal(at(w, target).tileX, dest);
        assert.equal(at(w, target).hp, hp);
      } else assert.ok(!at(w, target) || at(w, target).dying);
    } else w = step(210);
    assert.equal(marks(step(12)).length, left);
    if (kind === 1) {
      request({op:'restoreCheckpoint', checkpoint});
      for (let i = 0; i < 4; ++i) step(530);
      select(target);
      request({op:'move', x:16*32+16, y:12*32+16});
      w = step(200);
      assert.equal(at(w, target).tileX, 16);
      assert.equal(at(w, target).hp, target.hp);
    }
  }
}
console.log('OK rune cost, placement, flash, damage, air, sea, expiry and restore');

{
  const w = arena(false, [[12,12,0]]);
  assert.equal(w.minimapPixels.length, 128 * 128);
  assert.equal(w.overlays.fog.length, 16 * 1024);
  assert.equal(step().minimapPixels.length, 128 * 128);
  assert.equal(step(39).minimapPixels, undefined);
  assert.ok(step().minimapPixels);
  assert.equal(request({op:'step', cycles:4, viewport:[1,2]}).minimapPixels, undefined);
  assert.ok(step().minimapPixels);
}
console.log('OK minimap redraw on launch, stationary and after a scroll');
