use serde::Serialize;
use std::collections::BTreeMap;
use tidewater_formats::script::{MISSILE_KINDS, Op, Scripts};
use tidewater_sim::{Missile, TILE_PX, World, slots::PERMANENT_EFFECTS, spells::Fx};

#[derive(Serialize)]
pub(super) struct MapEffect {
    pub kind: u8,
    pub x: i32,
    pub y: i32,
    pub frame: u8,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub mirrored: bool,
}

pub(super) struct EffectAnimations([Animation; MISSILE_KINDS]);

impl EffectAnimations {
    pub(super) fn new(scripts: &Scripts) -> Self {
        Self(std::array::from_fn(|kind| {
            Animation::new(scripts, kind as u8).unwrap_or_default()
        }))
    }

    pub(super) fn visible(&self, world: &World, player: u8) -> Vec<MapEffect> {
        let reveal = world.reveal_view();
        world
            .missiles
            .iter()
            .skip(PERMANENT_EFFECTS)
            .flatten()
            .filter_map(|effect| {
                let age = effect.visible_age()?;
                let x = effect.pos.0.div_euclid(TILE_PX);
                let y = effect.pos.1.div_euclid(TILE_PX);
                if !reveal && !(-1..=1).any(|dy| (-1..=1).any(|dx| !world.vision.unseen_by(player, x + dx, y + dy))) {
                    return None;
                }
                let (column, mirrored) = facing(effect);
                let base = self.0.get(effect.kind as usize)?.frame(age, effect);
                Some(MapEffect {
                    kind: effect.kind,
                    x: effect.pos.0,
                    y: effect.pos.1,
                    frame: base.checked_add(column)?,
                    mirrored,
                })
            })
            .collect()
    }
}

/// Only sheets that contain five facings per animation frame take a direction column.
fn facing(effect: &Missile) -> (u8, bool) {
    if !matches!(effect.kind, 0x00..=0x03 | 0x07 | 0x0a | 0x0d..=0x12 | 0x18 | 0x1b) {
        return (0, false);
    }
    let (dx, dy) = (effect.to.0 - effect.from.0, effect.to.1 - effect.from.1);
    if (dx, dy) == (0, 0) {
        return (0, false);
    }
    let angle = f64::from(dx).atan2(-f64::from(dy));
    let index = ((angle / std::f64::consts::FRAC_PI_4).round() as i8).rem_euclid(8) as usize;
    ([0, 1, 2, 3, 4, 3, 2, 1][index], index >= 5)
}

#[derive(Default)]
struct Animation {
    start: u8,
    flight: Track,
    landing: Track,
}

impl Animation {
    fn new(scripts: &Scripts, kind: u8) -> Option<Self> {
        // The start step restarts the script with wait=1, so it keeps the
        // start script's frame until the next update.
        let mut script = Cursor::new(scripts.missile_animation(kind, 0)?, 0);
        let mut start = None;
        for _ in 0..64 {
            if script.next_wait(scripts)?.1 {
                start = Some(script.frame);
                break;
            }
        }
        let start = start?;
        let single_pass = matches!(kind, 0x08 | 0x09 | 0x0b | 0x15..=0x17 | 0x19..=0x1a | 0x1c);
        let flight = Track::read(scripts, scripts.missile_animation(kind, 1)?, start, single_pass)?;
        // These shots and Blizzard shards play entry 2 in the missile's
        // own slot. Other impacts spawn separate effects.
        let landing = if matches!(kind, 0x00 | 0x05 | 0x0a | 0x0d | 0x1b) {
            Track::read(scripts, scripts.missile_animation(kind, 2)?, start, true)?
        } else {
            Track::default()
        };
        Some(Self { start, flight, landing })
    }

    fn frame(&self, age: u16, effect: &Missile) -> u8 {
        if let Fx::Shard {
            landed: landed @ 1..=4, ..
        } = effect.fx
        {
            return self.landing.frame(usize::from(4 - landed)).unwrap_or(self.start);
        }
        if matches!(effect.fx, Fx::Shot { .. })
            && age > effect.flight
            && let Some(frame) = self.landing.frame(usize::from(age - effect.flight - 1))
        {
            return frame;
        }
        age.checked_sub(1)
            .and_then(|elapsed| self.flight.frame(usize::from(elapsed)))
            .unwrap_or(self.start)
    }
}

#[derive(Default)]
struct Track {
    frames: Vec<u8>,
    loop_start: Option<usize>,
}

impl Track {
    fn read(scripts: &Scripts, pc: u16, start: u8, single_pass: bool) -> Option<Self> {
        let mut cursor = Cursor::new(pc, start);
        let mut track = Self::default();
        let mut visited = BTreeMap::new();
        // The original effects have short tracks. Bound malformed scripts
        // so an invalid installation cannot stall a browser.
        for _ in 0..512 {
            if let Some(at) = visited.insert((cursor.pc, cursor.frame), track.frames.len()) {
                track.loop_start = Some(at);
                return Some(track);
            }
            let (wait, step) = cursor.next_wait(scripts)?;
            if single_pass && step {
                break;
            }
            track
                .frames
                .extend(std::iter::repeat_n(cursor.frame, usize::from(wait)));
        }
        Some(track)
    }

    fn frame(&self, age: usize) -> Option<u8> {
        if age < self.frames.len() {
            return Some(self.frames[age]);
        }
        if let Some(start) = self.loop_start {
            let period = self.frames.len() - start;
            return self.frames.get(start + (age - start) % period).copied();
        }
        self.frames.last().copied()
    }
}

struct Cursor {
    pc: u16,
    frame: u8,
}

impl Cursor {
    fn new(pc: u16, frame: u8) -> Self {
        Self { pc, frame }
    }

    fn next_wait(&mut self, scripts: &Scripts) -> Option<(u16, bool)> {
        for _ in 0..64 {
            let op = scripts.decode(self.pc)?;
            self.pc = self.pc.checked_add(op.size() as u16)?;
            match op {
                Op::Frame(frame) | Op::MoveFrame(_, frame) | Op::Move2Frame(_, frame) => self.frame = frame,
                Op::Jump(pc) => self.pc = pc,
                Op::StepDone => return Some((1, true)),
                Op::Wait(wait)
                | Op::WaitHasteSlow(wait)
                | Op::WaitHaste(wait)
                | Op::WaitSlow(wait)
                | Op::WaitCarry(wait) => return Some((if wait == 0 { 256 } else { u16::from(wait) }, false)),
                Op::Halt => return Some((256, false)),
                _ => {}
            }
        }
        None
    }
}

/// Small sheets absent from the prepacked web atlases. Decode only on map
/// load, from the same installation as the simulation. Index 0 is clear.
#[derive(Serialize)]
pub(super) struct Overlays {
    palette: Vec<[u8; 3]>,
    charms: Vec<Vec<u8>>,
    shadow: Vec<u8>,
    cycling: super::colours::Sheets,
    fog: Vec<u8>,
    // Terrain cycles are [first palette entry, last entry, period].
    cycles: [[u8; 3]; 2],
    water: Vec<(u16, Vec<u8>)>,
}

impl Overlays {
    pub(super) fn load(
        install: &mut tidewater_formats::install::Install,
        era: tidewater_formats::pud::Era,
        terrain: &[u16],
        tiles: &tidewater_formats::tileset::Tileset,
    ) -> anyhow::Result<Self> {
        use tidewater_formats::{grp::Grp, pud::Era};

        let cycles = match era {
            Era::Forest => [[38, 47, 8], [48, 56, 12]],
            Era::Winter => [[40, 47, 10], [48, 54, 12]],
            Era::Wasteland => [[38, 47, 12], [64, 70, 8]],
            Era::Swamp => [[38, 47, 12], [88, 95, 8]],
        };
        // Different animated indices can initially have identical RGB values.
        // Keep the original indices for each distinct water/shore tile in use.
        let mut used = vec![false; tiles.megatiles.len()];
        let mut water = Vec::new();
        for &id in terrain {
            let Some(seen) = used.get_mut(usize::from(id)) else {
                continue;
            };
            if std::mem::replace(seen, true) {
                continue;
            }
            let mut pixels = vec![0; 32 * 32];
            tiles.draw_megatile(usize::from(id), &mut pixels, 32);
            if pixels
                .iter()
                .any(|p| cycles.iter().any(|[first, last, _]| first <= p && p <= last))
            {
                water.push((id, pixels));
            }
        }
        let charms = Grp::parse_uncompressed(&install.read(r"Art\Unit\Other\charms.grp")?)?;
        let shadow = Grp::parse(&install.read(r"Art\Unit\Other\shadow.grp")?)?;
        let frame = shadow
            .frames
            .get(2)
            .ok_or_else(|| anyhow::anyhow!("Missing air shadow"))?;
        anyhow::ensure!(frame.pixels.len() == 23 * 23, "Unexpected shadow size");
        anyhow::ensure!(
            charms.frames.len() == 5 && charms.frames.iter().all(|f| f.pixels.len() == 16 * 16),
            "Unexpected spell icons"
        );
        Ok(Self {
            cycles,
            water,
            cycling: super::colours::load(install, era)?,
            fog: tiles
                .minitiles
                .get(..16 * 1024)
                .ok_or_else(|| anyhow::anyhow!("Missing fog shapes"))?
                .to_vec(),
            palette: tiles.palette.0.map(|c| c.map(|channel| channel & 0xfc)).to_vec(),
            charms: charms.frames.into_iter().map(|f| f.pixels).collect(),
            shadow: frame.pixels.clone(),
        })
    }
}

fn fire_sheet(hp: u16, maximum: u16) -> Option<(usize, u8)> {
    if hp < maximum / 2 {
        Some((0x14, 10))
    } else if u32::from(hp) < 3 * u32::from(maximum) / 4 {
        Some((0x13, 6))
    } else {
        None
    }
}

impl EffectAnimations {
    /// The two permanent missiles share a clock across all buildings. Keep
    /// that clock at full tick precision even in battles over 65535 cycles.
    pub(super) fn fire(&self, u: &tidewater_sim::Unit, maximum: u16, tick: u32) -> Option<(usize, u8)> {
        if !u.building || u.construction.is_some() || u.dying || u.hp == 0 {
            return None;
        }
        let (kind, frames) = fire_sheet(u.hp, maximum)?;
        let animation = &self.0[kind];
        let frame = animation.flight.frame(tick as usize).unwrap_or(animation.start);
        Some((kind, (frame + u.variation) % frames))
    }
}

pub(super) fn charms(u: &tidewater_sim::Unit) -> u8 {
    if u.building {
        return 0;
    }
    u8::from(u.bloodlust > 0)
        | (u8::from(u.haste > 0) << 1)
        | (u8::from(u.haste < 0) << 2)
        | (u8::from(u.invisibility > 0) << 3)
        | (u8::from(u.unholy_armor > 0) << 4)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fire_thresholds_are_strict_and_round_down() {
        assert_eq!(fire_sheet(900, 1200), None);
        assert_eq!(fire_sheet(899, 1200), Some((19, 6)));
        assert_eq!(fire_sheet(600, 1200), Some((19, 6)));
        assert_eq!(fire_sheet(599, 1200), Some((20, 10)));
        assert_eq!(fire_sheet(4, 9), Some((19, 6)));
        assert_eq!(fire_sheet(0, 0), None);
    }
}
