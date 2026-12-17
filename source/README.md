# Tidewater source overlay

The files under `source/` are the browser host and engine overrides used by this
project. They are derived from **Tidewater** (https://github.com/nlwstein/tidewater)
pinned at `aca98d2c889d80741e1dc428ebf3043ade16e6e3`, licensed under
MPL-2.0 (full text in `../LICENSE-TIDEWATER.txt`).

This folder is source code only. It contains no Warcraft II game data.

Build instructions:

1. Check out Tidewater at `aca98d2c889d80741e1dc428ebf3043ade16e6e3`.
2. Copy the contents of this folder over that checkout.
3. Build:

   ```sh
   cargo build --locked --release -p tidewater-web --target wasm32-unknown-unknown
   ```

The public runtime `../play/tidewater_web.wasm` is built from this overlay
with Rust 1.97.1. The overlay uses the pinned client's platform-independent
`crates/client/src/minimap.rs` directly. Spell icons, air shadows, fog shapes,
palettes and animated sprite indices come from the installed package at runtime.

SHA-256 of the shipped WASM:
`c4f16e6f2f0bcbb630b4adfd80def930628cb75c4410da40fca1889d7b5e406c`.
