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

The release ships the gameplay pilot's tested WebAssembly binary as
`../play/tidewater_web.wasm`, unchanged from pilot revision
`e746e32`. The matching Rust overlay and binary last changed together in
pilot revision `7b1bba5ce1ec2ddd91b032d8f418acb11ec242b3`.

SHA-256 of the shipped WASM:
`615daf7ed619878a2dc18266468948cc85d6272634586d9b84e2f06f124050b3`.
