# Warcraft II Web

A clean-room browser shell for **Warcraft II**, built on the open-source
[Tidewater](https://github.com/nlwstein/tidewater) engine. You bring your own
game files; this repository ships none.

**Project status: R1 — shell preview.** The app installs, explains what game
files are needed and shows the legal pages. Game file import and actual battles
arrive in R2. The shell is not playable yet.

Live preview: https://superoles-red.github.io/warcraft2-tidewater-web/

## What this is

- A static web app (no server, no build step) that can be installed as a PWA.
- A clean repository: no MPQ archives, maps, art, music, voice or video from the
  retail game, and no such files in the git history.
- A shell for a later BYOP (bring your own package) flow: in R2 the player will
  pick their own `War2Dat.mpq` / `War2Patch.mpq`, and the files will be
  processed locally in the browser.

## What this is not

- It is not a distribution of Warcraft II. No game data is provided, and no
  download links, keys or copyrighted assets are included.
- It is not affiliated with Blizzard Entertainment. Warcraft II is a trademark
  of Blizzard Entertainment, Inc.

## Game files you will need (R2)

| File | Size | Status | Notes |
|---|---:|---|---|
| `War2Dat.mpq` | ~26 MB | required | Core game archives |
| `War2Patch.mpq` | ~270 KB | recommended | Patch data |
| `Install.mpq` | ~470 MB | optional | Music, voice, videos |
| `Maps/` | ~13 MB | optional | Extra Quick Battle maps |
| `GameSFX/` | ~22 MB | optional | Extracted sound effects |

Use a legally acquired **Warcraft II Battle.net Edition** (GOG or CD). This
project does not provide the game files.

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
js/shell.js             routing, RU/EN switching, PWA install prompt
locales/                interface texts (our own strings)
assets/                 neutral app icons (our own artwork)
sw.js                   service worker: caches the shell only
manifest.webmanifest    PWA manifest
source/                 Tidewater source overlay (MPL-2.0), no game data
tools/check_no_game_data.py
tests/shell.test.mjs
```

## Engine source

`source/` is the browser host and engine override set for Tidewater pinned at
`aca98d2c889d80741e1dc428ebf3043ade16e6e3`. To build the WebAssembly engine,
copy the contents of `source/` over that Tidewater checkout and run:

```sh
cargo build --locked --release -p tidewater-web --target wasm32-unknown-unknown
```

The compiled `tidewater_web.wasm` is not committed in R1. The reproducible
build belongs to W2-020.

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
| R1 (current) | installable shell, add-files guidance, RU/EN interface, legal pages |
| R2 | minimum import, content passport, battle atlases, battles, saves |
| R3 | compact media (music, voice, videos), original menu look |
| R4 | edition matrix, resilience, devices |
| R5 | release and old-preview cleanup |
