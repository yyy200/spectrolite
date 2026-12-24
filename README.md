# spectrolite

An in-browser spectrogram viewer for local MP3 files. Drop in an MP3 to see its full length, then zoom, pan and play it at [yelmays.me/spectrolite](https://yelmays.me/spectrolite/). Decoding and the STFT run in WebAssembly in a Web Worker, and drawing is WebGL2. Files never leave your machine.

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
      decode["Symphonia MP3 decoder, mixes to mono"] --> stft[STFT, 8-bit dB]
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
- **Changed MP3 decoder:** `vendor/symphonia-bundle-mp3` is Symphonia's decoder with [local changes](vendor/symphonia-bundle-mp3/README.md) under its own license, MPL 2.0. It adds up the channels before the last decoding steps, so that those run once instead of twice. That [about halves the decoding time](performance/decoder/README.md) of the test files. An hour of audio now finishes in [2.1 s in Chrome and 2.4 s in Safari](performance/README.md#with-the-faster-mp3-decoder), or 1.6 s and 2.0 s with WebGPU. The tables on this page are from before this change.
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
npm run dev          # http://localhost:5173/spectrolite/
npm test             # Rust tests
npm run build        # wasm and static site into web/dist
npm run build:gpu    # the same with the WebGPU switch, into web/dist-gpu
npm run test:browser # compares the two STFTs in Chrome
npm run test:switch  # checks the WebGPU switch in Chrome, after build:gpu
```

Both folders are static sites that must be served under `/spectrolite/`. `npm run preview -w web -- --outDir dist-gpu` does that locally. Every push to `master` runs the tests and publishes `web/dist-gpu` to GitHub Pages. Pull requests get the same build without publishing.

| Folder | Contents |
| --- | --- |
| `core/` | Rust crate `spectrogram-core`: decoder, STFT, tile levels, wasm API |
| `web/` | Vite and TypeScript frontend, no framework |
| `scripts/` | Wasm build script and a test-signal generator |
| `performance/` | Performance tests, their results and charts |

## WebGPU

A second STFT runs on the GPU. The switch in the header picks between it and wasm, and always starts on wasm. Switching computes the open file again and keeps the zoom and playback position.

- **Beta:** WebGPU is marked as beta, because it has only been measured on one Mac. "How fast?" in the header shows the measured gains. The figures are in [`web/src/speed.ts`](web/src/speed.ts) and the ["How it was built"](web/how-it-was-built/index.html) page, with three of them repeated on the [start screen](web/index.html), and need updating by hand after new measurements.
- **What ran:** the label next to the switch shows it. If WebGPU fails, wasm takes over and the label says so. The switch is disabled in browsers without WebGPU.
- **Loading:** the WebGPU code is a separate file that is only downloaded when the switch is first turned on. `?backend=webgpu` in the address starts with it on.
- **Building without it:** the published site is `npm run build:gpu`. `npm run build` leaves out the switch and all WebGPU code, which CI checks on every push and pull request. For `npm run dev`, set `VITE_ENABLE_WEBGPU=true` in `web/.env.local`. See [`web/.env.example`](web/.env.example).
- **How it works:** MP3 decoding and the coarser tile levels stay in wasm. The GPU gets batches of 256 windows and returns the 8-bit columns, so the tiles have the same format.
- **If the GPU device is lost,** wasm does the rest of the file, starting after the last finished column.
- **Accuracy:** on a sine, a chirp and an MP3, no value differs from wasm by more than 1 of 255 steps, or 0.35 dB. `npm run test:browser` checks this in the installed Chrome, and skips if it has no WebGPU.

Time to compute the STFT, in milliseconds per minute of audio, and to finish the whole file. Lower is better.

| Browser | File | STFT, wasm | STFT, wasm SIMD | STFT, WebGPU | Whole file, wasm SIMD | Whole file, WebGPU |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chrome 159 | 1 min | 57.3 | 45.3 | **11.1** | 0.12 s | **0.09 s** |
| Chrome 159 | 10 min | 44.0 | 31.7 | **7.4** | 0.73 s | **0.50 s** |
| Chrome 159 | 60 min | 42.8 | 30.5 | **7.5** | 4.09 s | **2.72 s** |
| Safari 26.6 | 1 min | 50.0 | 36.0 | **11.5** | 0.15 s | **0.13 s** |
| Safari 26.6 | 10 min | 42.3 | 29.4 | **8.4** | 0.79 s | **0.61 s** |
| Safari 26.6 | 60 min | 41.5 | 29.0 | **8.1** | 4.25 s | **2.95 s** |

- **WebGPU is faster than wasm SIMD in every case:** the STFT takes 68% to 77% less time.
- **The wasm times are from before its lookup table.** With it, the wasm SIMD STFT takes 14.8 ms in Chrome and 15.0 ms in Safari for the 60-minute file, and the whole file 3.15 s and 3.39 s. WebGPU is still ahead, by less. See the [newer results](performance/README.md#with-a-lookup-table).
- **Whole files gain less,** 14% to 34%, because MP3 decoding stays in wasm. With WebGPU it is most of the remaining time.
- **Conditions:** 23 December 2026, on the same Mac and synthetic audio as below. Medians of 10 loads each, in random order, with a new page for every load. Phones and other GPUs have not been measured. The [full results](performance/results/mac/README.md#backends) have the spread.

## Performance

Measured from 21 to 23 December 2026 with a 60-minute MP3. Each time and memory figure is the median of 5 to 10 runs, and the frame rate pools 5 runs.

| | Mac, Chrome 159 | Mac, Firefox 162 | Mac, Safari 26.6 | iPhone 17 Pro Max | iPhone 15 Pro |
| --- | ---: | ---: | ---: | ---: | ---: |
| First columns on screen | 0.10 s | 0.15 s | 0.16 s | 0.20 s | 0.20 s |
| Whole file done, SIMD build | 4.1 s | 4.5 s | 4.3 s | 5.1 s | 5.7 s |
| Whole file done, scalar build | 5.8 s | 6.3 s | 6.5 s | 7.7 s | 9.2 s |
| Peak memory added | 865 MB | 1,175 MB | 732 MB | not measured | not measured |
| Frames on time at 60 fps, worst test | 100% | 100% | 97.6% | 97.7% | 99.7% |
| Longest file that loaded | 4 hours | 4 hours | 4 hours | 3 hours | 4 hours |

- **Speed:** the first columns appear in about 0.2 s or less. An hour of audio is done in under 5 s on the Mac and under 6 s on the phones.
- **Smoothness:** panning, zooming and playback keep at least 97% of frames on time at 60 frames a second in every browser and on both phones.
- **Memory:** this is the main limit. On the Mac, an hour adds 0.7 to 1.2 GB depending on the browser, and four hours add 2.1 to 2.5 GB.
- **Long files on phones:** both iPhones loaded 3 hours. The 17 Pro Max failed at 4 hours and the iPhone 15 Pro at 6, most likely because they ran out of memory.
- **WebAssembly or JavaScript:** the same STFT in plain JavaScript takes 1.4 to 1.9 times as long as the SIMD build on the Mac, depending on the browser, and 1.5 to 1.6 times on the iPhones. In Safari, on the Mac and the phones, Wasm without SIMD is about as fast as JavaScript. MP3 decoding hasn't been compared yet.
  - **Since then,** both versions got a lookup table for the logarithm. On the Mac, the JavaScript STFT now takes 2.9 times as long as the SIMD build in Chrome and 1.9 times in Safari, and the SIMD build finishes an hour of audio in 3.2 s and 3.4 s. The [newer results](performance/README.md#with-a-lookup-table) have the details. The other figures in this section are from before the change.
- **SIMD:** the SIMD build finishes an hour of audio 28% to 38% sooner than the scalar one.

**Test conditions:** Apple M5 Pro with 24 GB of memory, macOS 26.6.2, on mains power and otherwise not in use, and two iPhones with Safari 27.2. The file is synthetic audio at 192 kbps, 44.1 kHz stereo. Slower computers and Android phones have not been measured.

The [performance folder](performance/README.md) has the charts, the raw data, the method and the scripts to repeat the tests.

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
| Safari 27.2 | Tested on iPhone |

## Credits

The viridis and magma colour maps come from [BIDS/colormap](https://github.com/BIDS/colormap) (CC0).
