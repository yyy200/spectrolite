# Performance tests

How fast spectrolite is, how much memory it uses and how smoothly it moves, measured from 21 to 23 December 2026 in Chrome, Firefox and Safari on one Mac, and in Safari on two iPhones. The raw data and the scripts that produced it are in this folder.

## Results

Every run on the Mac finished. On the phones, only the longest files failed. Figures are medians for the default SIMD build unless noted. The full tables for the [Mac](results/mac/README.md) and the [iPhones](results/iphone/README.md) add the spread and every case.

| 60-minute file | Mac, Chrome 159 | Mac, Firefox 162 | Mac, Safari 26.6 | iPhone 17 Pro Max | iPhone 15 Pro | Target |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First columns on screen | 0.10 s | 0.15 s | 0.16 s | 0.20 s | 0.20 s | about 2 s |
| Whole file done | 4.1 s | 4.5 s | 4.3 s | 5.1 s | 5.7 s | none |
| Peak memory added | 865 MB | 1,175 MB | 732 MB | not measured | not measured | about 1,000 MB |
| Frames on time at 60 fps, worst test | 100% | 100% | 97.6% | 97.7% | 99.7% | 95% |
| Longest file that loaded | 4 hours | 4 hours | 4 hours | 3 hours | 4 hours | none |

Four hours was the longest file tried on the Mac.

### Speed

![Time to load a 60-minute MP3 with the SIMD and scalar builds](charts/speed.svg)

- On the Mac, the first columns appear in 0.10 to 0.16 s for both 10 and 60 minutes, so a longer file doesn't delay them. The phones take 0.20 to 0.26 s.
- Compared with Safari on the Mac, a 60-minute file takes 20% longer on the iPhone 17 Pro Max and 33% longer on the iPhone 15 Pro.
- The SIMD build finishes a 60-minute file 28% to 38% sooner than the scalar one.
- The iPhone 15 Pro slowed down at times in the second half of its run, by up to about a third. Heat is a likely reason, but a web page can't check that.
- Decoding takes slightly more time than the STFT in every browser.
- The same Rust code without a browser takes 0.43 s for 10 minutes. Chrome takes 0.73 s, which includes moving the results to the page.
- In Chrome, the format makes a small difference. Ten minutes take 0.67 to 0.76 s across the stereo files, and 0.55 s in mono.

### WebAssembly or plain JavaScript

Is WebAssembly worth it? To find out, the STFT and the zoom levels were also written in plain JavaScript, with the same steps as the Rust code, and put in the same app. The live site doesn't include that version.

![STFT time in WebAssembly and in plain JavaScript](charts/js.svg)

STFT times are in milliseconds for each minute of audio.

| 60-minute file | Mac, Chrome | Mac, Firefox | Mac, Safari | iPhone 17 Pro Max | iPhone 15 Pro |
| --- | ---: | ---: | ---: | ---: | ---: |
| STFT, Wasm with SIMD | 30.7 ms | 32.3 ms | 28.9 ms | 34.3 ms | 38.6 ms |
| STFT, Wasm without SIMD (scalar) | 43.2 ms | 42.8 ms | 42.2 ms | 49.9 ms | 57.3 ms |
| STFT, JavaScript | 57.7 ms | 52.8 ms | 40.5 ms | 52.1 ms | 60.8 ms |
| Whole file, all Wasm with SIMD | 4.10 s | 4.54 s | 4.28 s | 5.15 s | 5.64 s |
| Whole file, JavaScript STFT | 5.85 s | 5.86 s | 4.91 s | 6.24 s | 7.06 s |

- **Wasm with SIMD is the fastest in every browser and on both phones.** On the Mac, the JavaScript STFT takes 1.9 times as long in Chrome, 1.6 times in Firefox and 1.4 times in Safari. It takes 1.5 times as long on the iPhone 17 Pro Max and 1.6 times on the iPhone 15 Pro.
- **Much of the gain comes from SIMD.** Without it, Wasm is still well ahead in Chrome and Firefox. In Safari the two are close: JavaScript is about 4% faster on the Mac, and takes 4% to 6% longer than scalar Wasm on the phones.
- **The whole file gains less than the STFT.** With the JavaScript STFT, a 60-minute file takes 21% longer on the iPhone 17 Pro Max and 25% longer on the iPhone 15 Pro.
- **Only the STFT and zoom levels are compared.** Both versions decode the MP3 with the same Wasm decoder, so the whole-file times don't show how long an all-JavaScript app would take.
- **The output is the same picture.** Over five files, about 1 value in 75,000 differs, and never by more than 1 step out of 255.
- **The JavaScript was tuned, but it isn't the fastest possible.** In a quick test outside the browser, replacing the exact logarithm with a lookup table cut its STFT time by 30% to 40%. Both versions got one after these tests, as the next section shows.

#### With a lookup table

On 23 December 2026, both versions got a lookup table in place of the logarithm. The Wasm output is still exactly the same, and the JavaScript output is still within 1 step of 255. These newer times are the ones in the app's "How fast?" panel. The rest of this page is from before the change, including everything about Firefox and the iPhones.

| 60-minute file | Mac, Chrome | Mac, Safari |
| --- | ---: | ---: |
| STFT, Wasm with SIMD | 14.8 ms | 15.0 ms |
| STFT, Wasm without SIMD (scalar) | 26.9 ms | 27.6 ms |
| STFT, JavaScript | 42.7 ms | 29.0 ms |
| Whole file, all Wasm with SIMD | 3.15 s | 3.39 s |
| Whole file, JavaScript STFT | 4.90 s | 4.27 s |

- **Both versions gained, and Wasm with SIMD gained most.** Its STFT time fell by about half, and the JavaScript one by 26% to 28%.
- **JavaScript now takes 2.9 times as long as Wasm with SIMD in Chrome,** and 1.9 times in Safari.

#### With the faster MP3 decoder

Later on 23 December 2026, the app got a [changed MP3 decoder](decoder/README.md). Both versions of the app loaded the 60-minute file 5 times for each case, in random order and with a new browser each time. The older version already had the lookup table. The rest of this page is from before the change.

| 60-minute file | Chrome, before | Chrome, after | Safari, before | Safari, after |
| --- | ---: | ---: | ---: | ---: |
| Whole file, Wasm without SIMD (scalar) | 4.80 s | 3.41 s | 5.65 s | 4.01 s |
| Whole file, Wasm with SIMD | 3.17 s | 2.08 s | 3.42 s | 2.42 s |
| Whole file, WebGPU | 2.72 s | 1.60 s | 2.95 s | 1.96 s |
| Decoding, Wasm with SIMD | 33.4 ms | 15.4 ms | 35.4 ms | 18.7 ms |

- **Whole files finish 29% to 41% sooner.** Decoding takes about half the time, in milliseconds for each minute of audio, and the STFT takes the same.
- **The test file suits the change.** It is entirely mid-side stereo. A short plain stereo clip took about a third less time to decode.
- The raw data is in [`decoder/app-results.jsonl`](decoder/app-results.jsonl).

### Memory

![Peak memory added by 1, 2, 3 and 4-hour files](charts/memory.svg)

- Firefox is over the 1-hour target by about 18%. Chrome and Safari are under it.
- A 4-hour file loads in all three browsers on the Mac, but adds 2.1 to 2.5 GB. Each hour after the first adds roughly 350 to 600 MB.
- The spectrogram's textures account for much of this: by calculation, about 430 MB for each hour.

![Memory after opening the 60-minute file five times](charts/reopen.svg)

- Memory doesn't keep climbing when files are opened one after another. Firefox's goes up and down, and stays within about 80 MB of its first file at the highest.

### Smoothness

Frame times while moving around a 60-minute file. The table shows the share of frames that took no longer than one 60 fps frame, with 10% to spare.

| Motion | Mac, Chrome | Mac, Firefox | Mac, Safari | iPhone 17 Pro Max | iPhone 15 Pro |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pan | 100.0% | 100.0% | 98.5% | 100.0% | 99.9% |
| Pan, log scale | 100.0% | 100.0% | 98.1% | 99.7% | 99.8% |
| Zoom | 100.0% | 100.0% | 99.0% | 100.0% | 99.8% |
| Zoom, log scale | 100.0% | 100.0% | 98.7% | 99.9% | 99.9% |
| Playback | 100.0% | 100.0% | 97.6% | 99.6% | 99.7% |
| Pan while loading | 100.0% | 100.0% | 99.4% | 97.7% | 99.8% |

- No frame on the Mac took longer than 50 ms. The longest was 40 ms, in Safari.
- On the phones, one frame out of about 27,000 took longer than 50 ms: 76 ms, during playback on the iPhone 15 Pro.
- Chrome and Firefox drew about 120 frames a second, and Safari about 60 on the Mac and both phones, even when nothing was moving. Safari's rate is therefore its own limit and not spectrolite's.
- The lowest single run on the Mac was 95.4%, during playback in Safari.

### Longest file on a phone

| File | iPhone 17 Pro Max | iPhone 15 Pro |
| --- | --- | --- |
| 2 hours | loaded | loaded |
| 3 hours | loaded | loaded |
| 4 hours | failed twice | loaded |
| 6 hours | not tried | failed twice |

- A failure means that the page crashed or was reloaded partway. Running out of memory is the likely cause, but Safari doesn't say.
- It is surprising that the iPhone 15 Pro loaded the longer file, because the 17 Pro Max has more memory (12 GB against 8 GB). These tests don't explain it. Each length that loaded was only tried once, so treat 3 hours as the safe limit.

### What these results don't cover

- **Other devices:** only one fast Mac and two iPhones were tested, and no Android phones. Slower ones will take longer and may run out of memory.
- **Memory on phones:** a web page can't read it.
- **Synthetic audio:** real recordings may decode at a different speed.
- **Input and display delay:** see [Method](#method).

## Test conditions

| | |
| --- | --- |
| Mac | Apple M5 Pro, 15 CPU cores, 24 GB, model Mac17,9 |
| System | macOS 26.6.2, on mains power except where noted below, no thermal warnings |
| Browsers | Chrome 159.0.8154.113, Firefox 162.0.1, Safari 26.6.2, in visible 1440 × 900 windows on the built-in display |
| Phones | iPhone 17 Pro Max and iPhone 15 Pro, Safari 27.2, over Wi-Fi from the Mac. A web page can't read their power state or temperature |
| App | Production build of commit `565bf24` |
| Files | Synthetic MP3s, 192 kbps, 44.1 kHz stereo, unless the name says otherwise |

The JavaScript comparison has 90 more runs on the Mac, all with it idle and on mains power. It was stopped once and continued, and nine loads made while the Mac was in use were replaced. The two iPhones add 30 runs each, made on 23 December without errors. Their Wasm times there are within 4% of the speed test's, which ran on an earlier day.

One of the other 415 runs on the Mac, the first 4-hour one in Safari, began on battery power while the Mac was still in use. Its result was close to the other four, so it is kept.

Safari's memory tests were repeated the same evening. The first time, the script also counted WebKit processes that belonged to other apps. Those 20 runs were replaced, and [`run/memory.mjs`](run/memory.mjs) now counts only Safari's own.

## The scripts

The scripts test the production build in `web/dist` without changing it. A small script, [`run/probe.js`](run/probe.js), is added to the page to record times from outside the app. The suite needs Node 22 or later, `lame`, and the tools from the [main README](../README.md#run-and-build). It adds no packages.

## Before measuring

1. Build the app and the test files. The files take about 1.4 GB and are not in git. The 6-hour one is only for phones.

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
| `node performance/run/suite.mjs memory` | Peak and settled memory for 1, 2, 3 and 4 hours | All |
| `node performance/run/suite.mjs reopen` | Memory after opening the 1-hour file five times | All |
| `node performance/run/suite.mjs smoothness` | Frame times while panning, zooming, playing and loading | All |
| `node performance/run/suite.mjs variety` | Load speed for other bitrates, sample rates, mono, and any MP3s in `performance/files/real/` | Chrome |
| `node performance/run/suite.mjs backends` | The same as `speed` for the wasm, wasm SIMD and WebGPU STFT. Needs `npm run build:gpu` first | Chrome, Safari |
| `node performance/run/suite.mjs js` | Load speed with the JavaScript STFT, next to both Wasm builds, for 10 and 60 minutes | All |
| `node performance/run/suite.mjs panel` | The same as `js` for the 60-minute file only, for the app's "How fast?" panel | Chrome, Safari |
| `node performance/run/suite.mjs native` | The same Rust code without a browser | None |

The JavaScript comparison needs its decoder built first. The second command checks that both versions give the same output:

```bash
bash performance/js/build.sh
```

```bash
node performance/js/check.mjs
```

- Run one command at a time, and leave the Mac alone while it runs.
- A command stops after about 10 minutes, or the number given with `--minutes`. Run it again to continue.
- Ctrl+C stops within a few seconds. Finished runs are kept, and the interrupted one is repeated next time.
- `--browser chrome,firefox` limits the browsers.
- `--trial` does one run of each on short files and saves it apart from real results.

`node performance/run/summary.mjs` prints the results as tables, and `node performance/run/charts.mjs` redraws the charts.

## Running on an iPhone

The Mac serves a test page over Wi-Fi, and the page works through the jobs by itself and sends each result back. There is nothing to install on the phone.

1. Connect the phone and the Mac to the same Wi-Fi network. Guest and campus networks often stop devices from reaching each other.
2. On the phone, turn off Low Power Mode, set Settings > Display & Brightness > Auto-Lock to Never, plug it in, and turn the volume down. Close other apps.
3. On the Mac, start with the short check:

   ```bash
   node performance/run/phone.mjs --trial
   ```

   If macOS asks whether `node` may accept incoming connections, allow it.

4. Open the address it prints in Safari on the phone. Safari warns that the connection is not private, because the Mac made its own certificate. Check that the address is the one the Mac printed, tap Show Details, then visit this website. Tap Start, and leave the phone alone until the page says that it is done.
5. Do the same for the full run, without `--trial`. `--model "iPhone 16"` names a different phone.

   ```bash
   node performance/run/phone.mjs
   ```

- Every result is saved at once. After Ctrl+C or a lost connection, run the same command and open the page again to continue.
- If the page crashes, Safari normally reloads it and the test goes on. If Safari shows an error page instead, reload it yourself.
- From iOS 27, Safari runs plain `http` pages [without its compiler](https://bugs.webkit.org/show_bug.cgi?id=324968), which made a 10-minute file take 42.5 s on the iPhone 15 Pro instead of 1.5 s. That is why the page uses `https`. It checks for this mode, and for Lockdown Mode, before it measures anything.
- Anyone on the same network can open the page while the script runs. It only offers spectrolite and the synthetic test files.

`node performance/run/summary.mjs --iphone` prints the results as tables. The method below applies, with these differences:

- **Same page process:** each job loads the page again, but Safari itself isn't restarted.
- **JavaScript comparison:** it is part of the full run. A phone that has already done the other tests only does this one.
- **Several motions per load:** panning and zooming share one load, and so do the five playback recordings.
- **Memory:** a web page can't read it. Instead, 2, 3, 4 and 6-hour files are loaded in turn until one fails twice.
- **Those long files are read from the Mac in 1 MB pieces.** Holding them in the page would use up the memory being tested. Their load times depend on the Wi-Fi, so they aren't reported.

## Method

- **Repeats:** 10 runs for speed, variety, native and backends, 5 for memory, smoothness, the JavaScript comparison and the panel. Each round covers every case in a new random order.
- **Repeated backend runs:** 35 loads that overlapped with someone using the Mac were replaced, whatever their times. So were 3 Safari loads that couldn't read the file, with wasm and WebGPU alike. That Safari had opened about 180 automated sessions and logged that it couldn't get access to more files. Restarting it fixed this.
- **Fresh start:** each run opens a new browser. Chrome and Firefox get a new profile, and Safari uses its automation window.
- **JavaScript comparison:** the test server swaps the app's Wasm module for [`js/core.js`](js/core.js), which has the same functions. The page, the worker and the MP3 decoder's Rust code stay the same. STFT time includes averaging the zoom levels, but not cutting them into tiles.
- **First columns:** from picking the file to the start of the frame after the first columns were drawn.
- **Memory:** macOS's physical footprint for all of the browser's processes, minus the same browser with spectrolite open and no file. Readings take 0.1 to 0.25 s each, so a shorter spike can be missed.
- **Smoothness:** the page sends itself scroll and zoom events at a fixed speed and records the time between animation frames. That covers spectrolite's own work, but not trackpad or display delay.
- **Conditions:** every run in `results/` records the app build, browser and macOS versions, test file checksum, load, power state, thermal warnings and whether the Mac was in use.
- **Test audio:** made by [`scripts/make-wav.mjs`](../scripts/make-wav.mjs) and encoded with lame, so it is synthetic unless a file name starts with `real/`.
