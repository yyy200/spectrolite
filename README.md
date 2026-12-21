# sonogram

An in-browser spectrogram viewer for local MP3 files. Decoding and the STFT run in WebAssembly in a Web Worker, and drawing is WebGL2. Files never leave your machine.

Work in progress.

## Layout

- `core/`: Rust crate `sonogram-core` (MP3 decoding, STFT)
- `web/`: Vite + TypeScript frontend
- `scripts/`: build helpers

## Build

Needs Node 22+, Rust with the `wasm32-unknown-unknown` target, `wasm-pack` and `wasm-opt` (binaryen).

```bash
npm install
npm run build:wasm
npm run dev
```

`npm run build` writes the static site to `web/dist`, to be served under `/sonogram/`.
