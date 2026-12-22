# Performance tests

Scripts that measure sonogram on a Mac. There are no results yet.

They test the production build in `web/dist` without changing it. A small script, [`run/probe.js`](run/probe.js), is added to the page to record times from outside the app. The suite needs Node 22 or later, `lame`, and the tools from the [main README](../README.md#run-and-build). It adds no packages.

## Before measuring

1. Build the app and the test files. The files take about 570 MB and are not in git.

   ```bash
   npm run build
   ```

   ```bash
   node performance/run/files.mjs
   ```

2. For Safari, turn on automation, and close your own Safari windows before the memory tests. Memory is counted for the whole of Safari, so open tabs would blur the result. Other apps that use WebKit, such as Mail, are left out.

   ```bash
   safaridriver --enable
   ```

3. Plug the Mac in, turn off Low Power Mode, unlock the screen and close other apps.

## Running

| Command | Measures | Browsers |
| --- | --- | --- |
| `node performance/run/suite.mjs speed` | Decode, STFT, first columns and whole load, for 1, 10 and 60 minutes, SIMD and scalar | All |
| `node performance/run/suite.mjs memory` | Peak and settled memory for 1, 2 and 3 hours | All |
| `node performance/run/suite.mjs reopen` | Memory after opening the 1-hour file five times | All |
| `node performance/run/suite.mjs smoothness` | Frame times while panning, zooming, playing and loading | All |
| `node performance/run/suite.mjs variety` | Load speed for other bitrates, sample rates, mono, and any MP3s in `performance/files/real/` | Chrome |
| `node performance/run/suite.mjs native` | The same Rust code without a browser | None |

- Run one command at a time, and leave the Mac alone while it runs.
- A command stops after about 10 minutes, or the number given with `--minutes`. Run it again to continue.
- Ctrl+C stops within a few seconds. Finished runs are kept, and the interrupted one is repeated next time.
- `--browser chrome,firefox` limits the browsers.
- `--trial` does one run of each on short files and saves it apart from real results.

`node performance/run/summary.mjs` prints the results as tables.

## Method

- **Repeats:** 10 runs for speed, variety and native, 5 for memory and smoothness. Each round covers every case in a new random order.
- **Fresh start:** each run opens a new browser. Chrome and Firefox get a new profile, and Safari uses its automation window.
- **First columns:** from picking the file to the start of the frame after the first columns were drawn.
- **Memory:** macOS's physical footprint for all of the browser's processes, minus the same browser with sonogram open and no file. Readings take 0.1 to 0.25 s each, so a shorter spike can be missed.
- **Smoothness:** the page sends itself scroll and zoom events at a fixed speed and records the time between animation frames. That covers sonogram's own work, but not trackpad or display delay.
- **Conditions:** every run in `results/` records the app build, browser and macOS versions, test file checksum, load, power state, thermal warnings and whether the Mac was in use.
- **Test audio:** made by [`scripts/make-wav.mjs`](../scripts/make-wav.mjs) and encoded with lame, so it is synthetic unless a file name starts with `real/`.
