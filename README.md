# Warcraft II Web

A clean-room browser shell for **Warcraft II**, built on the open-source
[Tidewater](https://github.com/nlwstein/tidewater) engine. You bring your own
game files; this repository ships none.

**Project status: R2 — onboarding preview.** The app can be installed and checks
the game files you bring: a folder, ZIP, ISO or separate files (renamed files are
detected by content). **It is install-only:** the game does not run in a browser
tab. File packing and actual battles are the next steps.

Live preview: https://superoles-red.github.io/warcraft2-tidewater-web/

## What this is

- A static web app (no server, no build step) that can be installed as a PWA.
- A clean repository: no MPQ archives, maps, art, music, voice or video from the
  retail game, and no such files in the git history.
- A BYOP (bring your own package) flow: pick your own `War2Dat.mpq` (one file
  is enough), or `War2Patch.mpq` / `Install.mpq` for extras. A folder, ZIP or
  ISO image containing them also works. Inspection happens locally; nothing is
  uploaded.
- The current preview reports found/missing files, DOS editions, installers and
  repacks, and unsupported images. Packing and storage come next; RAR/7z and
  installers are detected but not unpacked.

## What this is not

- It is not a distribution of Warcraft II. No game data is provided, and no
  download links, keys or copyrighted assets are included.
- It is not affiliated with Blizzard Entertainment. Warcraft II is a trademark
  of Blizzard Entertainment, Inc.

## Game files you will need

| File | Size | Status | Notes |
|---|---:|---|---|
| `War2Dat.mpq` | ~26 MB | required | Core game archives |
| `War2Patch.mpq` | ~270 KB | optional | Patch data; the game runs without it |
| `Install.mpq` | ~470 MB | optional | Music, voice, videos |
| `Maps/` | ~13 MB | optional | Extra Quick Battle maps |
| `GameSFX/` | ~22 MB | optional | Extracted sound effects |

Use a legally acquired **Warcraft II Battle.net Edition** (GOG or CD). This
project does not provide the game files. DOS, Remastered, incomplete copies and
installers/repacks are reported with a short explanation instead of a generic
error.

The install screen is the only way in: browser tabs redirect to it, and the
welcome/game screens are available only in the installed app. This is deliberate
so the experience matches a home-screen app.

## Run locally

```sh
python3 -m http.server 8080
# open http://localhost:8080/
```

or `npm run serve` (no dependencies are installed).

## Verify

Requirements: Node.js 20+ and Python 3.9+.

```sh
npm test                  # shell contract tests
npm run check:data        # no game data in the working tree
npm run check:history     # no game data in any git blob
npm run accept:static     # all of the above
```

`accept:static` is the static gate. It does not prove that the game works; that
gate arrives with the engine in later releases. CI runs the same command.

## Structure

```
index.html              shell UI (screens: home, add files, install, about, settings)
css/shell.css           our styles
js/shell.js             screens, install gate, RU/EN switching, file results
js/intake.js            local file inspection (MPQ magic, ZIP/ISO listing)
locales/                interface texts (our own strings)
assets/                 neutral app icons (our own artwork)
sw.js                   service worker: caches the shell only
manifest.webmanifest    PWA manifest
source/                 Tidewater source overlay (MPL-2.0), no game data
tools/check_no_game_data.py
tests/shell.test.mjs    shell contract and data policy
tests/intake.test.mjs   MPQ/ZIP/ISO detection and summary logic
```

## Engine source

`source/` is the browser host and engine override set for Tidewater pinned at
`aca98d2c889d80741e1dc428ebf3043ade16e6e3`. To build the WebAssembly engine,
copy the contents of `source/` over that Tidewater checkout and run:

```sh
cargo build --locked --release -p tidewater-web --target wasm32-unknown-unknown
```

The compiled `tidewater_web.wasm` is not committed yet. The build was
reproduced locally in W2-020; committing the artifact is decided in W2-026.

## Data policy

- The repository and history are checked by `tools/check_no_game_data.py`.
- Forbidden: `*.mpq`, `*.pud`, `*.smk`, extracted audio/video/images from the
  game, and the old prototype's `art/`, `game/`, `scenarios/` folders.
- Images in this repository are allowed only under `assets/` and must be our own
  neutral artwork.
- The service worker caches only the shell file list. Game data will never go
  into the shell cache.

## Licenses

- Shell code, tooling and icons: MIT — see [LICENSE](LICENSE).
- Tidewater engine and modified crates in `source/`: MPL-2.0 — see
  [LICENSE-TIDEWATER.txt](LICENSE-TIDEWATER.txt).
- Full attribution: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Roadmap

| Version | Contents |
|---|---|
| R1 (done) | installable shell, add-files guidance, RU/EN interface, legal pages |
| R2 (in progress) | install gate, welcome, all-eating file check, RU/EN; next: unpack/store, content passport, battle atlases, battles, saves |
| R3 | compact media (music, voice, videos), original menu look |
| R4 | edition matrix, resilience, devices |
| R5 | release and old-preview cleanup |
