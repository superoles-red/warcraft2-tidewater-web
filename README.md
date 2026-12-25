# Warcraft II Tidewater Web

A mobile adaptation of Warcraft II: Battle.net Edition built on the open-source
[Tidewater](https://github.com/nlwstein/tidewater) engine. It includes the
campaigns and custom scenarios, with touch controls, English and Russian, and
compact audio and video. This repository ships no game data.

[Open the app](https://superoles-red.github.io/warcraft2-tidewater-web/)

## Install on iPhone

1. Open the site in Safari. Tap **Share → Add to Home Screen** and enable **Open as Web App** if shown.
2. Open the icon. Use **Add game ZIP** and choose your prepared Tidewater package in Files or iCloud Drive.
3. Import the package once. The app opens the game when it finishes. To check offline play, close the app, turn on airplane mode, and open the icon again.

Game files are verified against the package profile and copied into storage on
this device. Keep the personal ZIP in Files or iCloud Drive as your backup. The
package includes the original pilot's compact audio and video, scenarios and
Russian media. Change language in the game's settings without another download.

### Recover an installed game

If the old version displays “The offline shell is incomplete.”, open the same
Home Screen icon online and wait for the update. If the message stays on screen,
close the app from the app switcher and reopen it. Keep the icon and website
data to protect local saves. Use **Add game ZIP** with the original Tidewater
archive only if requested.

The app restores missing shell files using the build's integrity checks.
If only the package metadata was lost, it verifies the remaining files locally
before reconnecting them. The repair does not modify saved games.

Use **Files → Update** to check for a new shell. The shell updates separately
from the ZIP and applies on a safe menu screen. **Replace Game ZIP** opens the
local file picker. **Export Save** and **Import Save** transfer campaign progress
and the selected mission. The **Continue** slot preserves the current battle
and camera position and zoom on the same installation. Older checkpoints
without zoom still load at the original scale.

In a battle, drag to pan and pinch to zoom. To move units clear of the HUD,
pan up to 25 tiles beyond the top or bottom edge and 12 tiles past either
side. At least two tiles stay in view. Momentum stops when a map edge
reaches the center. Drag farther to use the full margin, or drag from
the empty margin to bring the map back without changing the selection.
With a mouse, scroll over the map
to zoom around the pointer. Escape backs out of a pending command or opens
the game menu. Campaign selection shows progress for each side, and Continue
shows the current mission or scenario.

### Battle groups

Each selection box adds friendly units to your current party, up to nine.
If buildings are selected, boxing even one of your units clears the buildings
and starts a new party. A box containing only buildings keeps a troop party intact.
On touch screens tap once, then drag from near that spot. With a mouse,
drag with the right button. A box can start in the black margin outside
the map. A single tap on empty ground or in the margin clears the party.
In the margin the game waits 0.3 seconds for a possible box gesture.
Tap an individual unit or building to start over. Buildings form separate parties.
On the map, hold a selected unit for 0.55 seconds to add nearby visible
units of the same type that you own. Double-tap a selected unit to remove
only that unit from the party. Double-tap an unselected friendly unit to
add it. Holding a unit's portrait still removes it from the party.
These gestures leave saved groups intact.

Double-tap an enemy to attack it. With a catapult or ballista in the party,
a direct first tap lets the second tap land slightly outside the same enemy.
Double-tap empty ground to move. Use Attack on the ground to advance while
engaging enemies, or Attack Ground to keep firing at a specific spot.

Six fixed buttons below the minimap also respond to keys **1–6**.
Hold an empty number to save the current selection. Hold a filled number
with that group selected or with nothing selected to confirm removal of
the shortcut. A different selection shows both rosters before replacement.
Tap once to select, then tap again to center the camera.
Double-tapping also centers it. A red or blue button is occupied, and a gold
rim marks the current selection. Losing a group frees only its own slot.
**Continue** restores slots 1–6, including gaps.

Double-tap another owned building to extend a building selection. Double-tap a portrait to
operate one building. Workers inside mines and passengers remain in a group
until they die or change owners. Recall the group after they exit to select
them again.

## Install on Android

Open the app page in Chrome. Use **Install app** on the page or choose
**Install and create shortcut → Install** in the Chrome menu. Open Warcraft II
from its own icon, then import the game ZIP.

## Share a build

Use **Settings → Share build** to share the official installation link. Choose
**Prepare ZIP**, then **Share ZIP** on iPhone or **Save ZIP to Downloads**
on Android. The recipient imports it into the installed shell. Campaign progress continues to use **Files → Export Save**.

The existing archive is **1.0**. Keep its verified profile in
`game-package-versions.json` alongside later profiles. Before releasing a new
shell, verify a fresh import of 1.0 and an update with 1.0 already installed.
Import an exported ZIP on a second installation and run it offline.

## Development

```sh
python3 tools/build_pages.py --write
npm run accept:static
python3 tools/build_pages.py --output /tmp/wc2-pages
python3 -m http.server 8080 --bind 127.0.0.1 --directory /tmp/wc2-pages
```

For an optional engine integration check, run
`node tools/verify_battle.mjs /path/to/game` with the directory containing
your local War2Dat.mpq and War2Patch.mpq. This creates temporary test scenarios
in memory, casts all 18 spells, checks projectile impacts, and damages and repairs
a building through both fire stages. No files from that directory are uploaded.

The release manifest fingerprints the public assets, runtime and WASM. A
separate private data profile lists the expected resources and hashes. The
service worker serves imported files from local storage, including byte ranges
for audio and video. GitHub Pages serves the clean `main` checkout.

To create the personal archive from the prepared local Tidewater pilot, use the
following with a new output path outside the checkout. The builder verifies each
resource against that pilot's `assets.json`.

```sh
python3 tools/build_game_package.py /path/to/prepared-pilot "/private/path/Warcraft II Tidewater.zip"
```

## Engine and licenses

The engine is [Tidewater at aca98d2](https://github.com/nlwstein/tidewater/tree/aca98d2c889d80741e1dc428ebf3043ade16e6e3).
The source overlay corresponds to the playable WASM. See [build provenance](source/README.md),
[Tidewater's MPL-2.0 license](LICENSE-TIDEWATER.txt), the shell's [MIT license](LICENSE),
and [third-party notices](THIRD_PARTY_NOTICES.md).
