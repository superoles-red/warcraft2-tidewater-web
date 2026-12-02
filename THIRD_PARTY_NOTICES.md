# Third-party notices

This repository contains code only. It does not contain Warcraft II game data:
no MPQ archives, maps, art, music, voice, videos or extracted assets.

## Tidewater engine

The WebAssembly engine, browser host and engine overrides in this project are
derived from **Tidewater**, an open-source clean-room reimplementation of the
Warcraft II engine.

- Upstream project: https://github.com/nlwstein/tidewater
- Pinned revision: `aca98d2c889d80741e1dc428ebf3043ade16e6e3`
- License: Mozilla Public License 2.0 (MPL-2.0)
- License text: [LICENSE-TIDEWATER.txt](LICENSE-TIDEWATER.txt)

Files under `source/` are copies of the build overlay used by this project and
are modified versions of Tidewater code. The corresponding source is available
in this repository. If you redistribute this project or a build of it, keep the
MPL-2.0 notices and make the source of the modified Tidewater files available as
required by the MPL-2.0.

The project does not link against or distribute any Blizzard code or data.

## Warcraft II

Warcraft II is a trademark of Blizzard Entertainment, Inc. This project is not
affiliated with, endorsed by or sponsored by Blizzard Entertainment. A legally
acquired copy of Warcraft II Battle.net Edition is required to play; the game
files are supplied by the player and are never part of this repository.

## Shell code

Unless stated otherwise, the shell code in this repository (HTML, CSS,
JavaScript, Python tooling, tests and icons) is licensed under the MIT License;
see [LICENSE](LICENSE).
