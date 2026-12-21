# sonogram

An in-browser spectrogram viewer for local MP3 files. Drop in an MP3 to see its full length, then zoom, pan and play it at [yelmays.me/sonogram](https://yelmays.me/sonogram/). Decoding and the STFT run in WebAssembly in a Web Worker, and drawing is WebGL2. Files never leave your machine.

<!-- TODO: demo GIF, for example ![Demo](docs/demo.gif) -->
_Demo GIF goes here._

## Using it

| Action | Input |
| --- | --- |
| Zoom | Ctrl or Cmd + wheel, trackpad pinch, touch pinch, `+` and `-` |
| Pan | Scroll, drag, left and right arrows |
| Seek | Click the spectrogram |
| Play or pause | Play button, or space with the plot focused |
| Show the whole file | Show all button, or `0` |

Keyboard shortcuts work while the plot has focus.

## How it works

```mermaid
flowchart LR
  subgraph main [Main thread]
    input[File input, drag and drop]
    view[Zoom and pan state]
    gl[WebGL2 renderer]
    axes[Axes and cursor]
    audio[audio element]
  end
  subgraph worker [Web Worker]
    slices[1 MB file slices]
    subgraph wasm [Rust, WebAssembly]
      decode[Symphonia MP3 decoder] --> mono[Mono mix] --> stft[STFT, 8-bit dB]
      stft --> pyramid[Tiles at 5 zoom levels]
    end
    slices --> decode
  end
  input -- File --> slices
  pyramid -- transferred blocks, progress --> gl
  gl -- ack --> slices
  view -- uniforms --> gl
  view --> axes
  input --> audio --> axes
```

- **STFT:** 2048-sample Hann window, hop 512, 1025 bins. Column `i` is centred on sample `i * 512`. Magnitudes are scaled so that a full-scale sine reads 0 dB, clamped to a 90 dB range and stored as one byte.
- **Streaming decoder:** Symphonia pulls from a blocking reader and loses a partly read frame if input runs out. The decoder therefore queues the slices and only reads while the queue holds more than a full frame.
- **Tiles:** each tile is an R8 texture up to 4096 columns wide. An hour is about 310,000 columns, so there are also four coarser levels, each averaging 4 columns of the level below. They add a third to the texture memory.
- **Zoom and pan** only change uniforms. The STFT runs once per file.
- **Backpressure:** the worker pauses when too many blocks have not been uploaded yet, which limits memory use.

## Run and build

You need Node 22 or later, Rust with the `wasm32-unknown-unknown` target, `wasm-pack`, and `wasm-opt` from binaryen. With Homebrew:

```bash
brew install rustup wasm-pack binaryen
/opt/homebrew/opt/rustup/bin/rustup toolchain install stable --profile minimal --target wasm32-unknown-unknown
```

```bash
npm install
npm run build:wasm   # both wasm builds, needed once before dev
npm run dev          # http://localhost:5173/sonogram/
npm test             # Rust tests
npm run build        # wasm and static site into web/dist
```

`web/dist` is a static site that must be served under `/sonogram/`. `npm run preview -w web` does that locally. Every push to `master` runs the tests and publishes the site to GitHub Pages.

| Folder | Contents |
| --- | --- |
| `core/` | Rust crate `sonogram-core`: decoder, STFT, tile levels, wasm API |
| `web/` | Vite and TypeScript frontend, no framework |
| `scripts/` | Wasm build script and a test-signal generator |

## Timings

Milliseconds per minute of audio, on an Apple M5 Pro with a 60-minute, 192 kbps, 44.1 kHz stereo MP3 of synthetic audio. Median of three runs of the production build.

| Browser | Build | Decode | STFT | Whole file |
| --- | --- | ---: | ---: | ---: |
| Chrome 159 | SIMD | 32.4 | 30.4 | 4.0 s |
| Chrome 159 | scalar | 47.2 | 42.5 | 5.7 s |
| Safari 26.6 | SIMD | 34.3 | 28.8 | 4.2 s |
| Safari 26.6 | scalar | 59.1 | 41.9 | 6.4 s |
| Firefox 162 | SIMD | 36.4 | 31.7 | 4.4 s |
| Firefox 162 | scalar | 54.5 | 42.0 | 6.1 s |

STFT time includes quantizing and building the coarser levels. The first block of columns is ready after about 0.1 s.

To measure your own files, open the browser console: timings are logged after each load. Add `?wasm=scalar` or `?wasm=simd` to the address to force a build.

To make a test file like the one above (needs `lame`):

```bash
node scripts/make-wav.mjs hour.wav 3600 music && lame -b 192 hour.wav bench/hour.mp3
```

## Browser support

The app needs WebGL2, module workers and WebAssembly. It uses WebAssembly SIMD where available and falls back to a scalar build.

| Browser | Status |
| --- | --- |
| Chrome 159 | Tested on macOS |
| Safari 26.6 | Tested on macOS |
| Firefox 162 | Tested on macOS |

## Credits

The viridis and magma colour maps come from [BIDS/colormap](https://github.com/BIDS/colormap) (CC0).
