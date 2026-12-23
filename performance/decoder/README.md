# Faster MP3 decoding

Ways to decode an MP3 faster, timed on 23 December 2026 on the Mac described in [the performance README](../README.md#test-conditions), with Chrome 159 and Safari 26.6.2.

Decoding only, in milliseconds for each minute of audio. Medians of 5 runs for the 60-minute file and 7 for the others.

| Method | Chrome, 60 min | Safari, 60 min | Chrome, 10 min | Safari, 10 min | Chrome, 12 s stereo | Safari, 12 s stereo |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Symphonia, as before | 31.1 | 33.8 | 30.7 | 32.9 | 36.4 | 39.9 |
| Changed Symphonia | 14.6 | 17.5 | 14.4 | 16.9 | 24.9 | 24.9 |
| Changed, 2 workers | 8.4 | 9.5 | 8.6 | 9.6 | 25.4 | 29.9 |
| Changed, 4 workers | 4.5 | 5.0 | 4.8 | 5.3 | 24.4 | 29.9 |
| Changed, 8 workers | 2.7 | 3.4 | 3.0 | 3.8 | 25.9 | 34.9 |
| The browser's decoder (WebCodecs) | 54.3 | 104.4 | 54.1 | 104.1 | 59.8 | 99.7 |

- The 10 and 60-minute files are entirely mid-side stereo, which suits the changed decoder best. The 12-second file is plain stereo with a more varied sound. It is too short to split between workers, and its times are rough because Safari's clock has 1 ms steps.
- Workers were started before the clock. With the whole file already in memory, they show what splitting can gain, not what the app would. In the app, the STFT and reading the file add to this.
- WebCodecs got one chunk for each MP3 frame. It hands over both channels, which are then averaged in JavaScript.
- Every method gave the same samples as before to within 0.0000004, except Safari's WebCodecs, which was within 0.00003. This was checked on the 30-second fixture in both browsers and on a 1-minute file in Chrome.
- Not tested: phones, Firefox, and real music.

What changed in Symphonia is in [`vendor/symphonia-bundle-mp3/README.md`](../../vendor/symphonia-bundle-mp3/README.md).

The whole app with the new decoder is in [the performance README](../README.md#with-the-faster-mp3-decoder).

## Running

```bash
bash performance/decoder/build.sh
```

```bash
node performance/decoder/bench.mjs chrome time 5 performance/files/60min.mp3
```

`check 0` instead of `time 5` compares the output of every method with the original decoder. `safari` needs `safaridriver --enable` first. For a native comparison with the original crate on any files:

```bash
bash scripts/cargo.sh run --release --manifest-path performance/decoder/Cargo.toml -- compare <file.mp3>
```

To time whole files in two builds of the app, made with `npm run build:gpu`:

```bash
node performance/decoder/app.mjs 5 <old dist-gpu> web/dist-gpu <results.jsonl>
```
