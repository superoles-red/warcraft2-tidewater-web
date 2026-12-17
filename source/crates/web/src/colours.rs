//! The web atlas stores RGBA. Keep a sparse copy of the original indices
//! whose RGB changes during play, including pixels sharing a starting RGB.
use anyhow::Result;
use std::collections::BTreeMap;
use tidewater_formats::{
    grp::Grp,
    install::Install,
    pud::Era,
    sprites::{EFFECT_FILES, unit_sheet_candidates},
};

pub(super) type Sheets = BTreeMap<String, BTreeMap<usize, Vec<u32>>>;

pub(super) fn load(install: &mut Install, era: Era) -> Result<Sheets> {
    let mut tables = Sheets::new();
    let mut active = [false; 256];
    active[240..=244].fill(true);
    active[if era == Era::Swamp { 4 } else { 202 }] = true;
    if era == Era::Winter {
        active[205..=207].fill(true);
    } else if era == Era::Swamp {
        active[5..=9].fill(true);
    }
    let mut add = |name: String, art: Grp| {
        for (frame, f) in art.frames.iter().enumerate() {
            let mut changes = Vec::new();
            for (pos, &index) in f.pixels.iter().enumerate() {
                if active[index as usize] {
                    // Low byte = original colour, upper bytes = cropped pixel offset.
                    changes.push((pos as u32) << 8 | u32::from(index));
                }
            }
            if !changes.is_empty() {
                tables.entry(name.clone()).or_default().insert(frame, changes);
            }
        }
    };
    // All sheets using the animated entries in the supported package,
    // including wreckage, the portal, the circle and winter buildings.
    for kind in [
        8, 11, 18, 20, 21, 26, 27, 28, 29, 30, 31, 32, 33, 38, 39, 51, 62, 65, 69, 71, 75, 77, 83, 86, 87, 97, 99, 100,
        101, 102, 105,
    ] {
        if let Some(file) = unit_sheet_candidates(kind, era)
            .iter()
            .find(|file| install.contains(file))
        {
            add(kind.to_string(), Grp::parse(&install.read(file)?)?);
        }
    }
    for (kind, folder) in [(26, "Human"), (27, "Orc")] {
        let path = format!(r"Art\Unit\{folder}\tankero.grp");
        add(format!("{kind}:oil"), Grp::parse(&install.read(&path)?)?);
    }
    for k in [17, 18] {
        let path = format!(r"Art\Unit\Other\{}.grp", EFFECT_FILES[k]);
        add(format!("fx{k}"), Grp::parse(&install.read(&path)?)?);
    }
    let stem = match era {
        Era::Forest => "portrait",
        Era::Winter => "s_port",
        Era::Wasteland => "l_port",
        Era::Swamp => "x_port",
    };
    add(
        "icons".into(),
        Grp::parse(&install.read(&format!(r"Art\Unit\Portrait\{stem}.grp"))?)?,
    );
    Ok(tables)
}
