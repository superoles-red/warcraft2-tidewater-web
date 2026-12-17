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
with Rust 1.97.1. The browser reads spell icons, air shadows and map palettes
at runtime from the installed package. The original pilot hash is superseded.

SHA-256 of the shipped WASM:
`51ab3dbc3583493d505efbfc8b96368c8287a7b5cdbd8cf2f2c18690ec6d0d46`.
