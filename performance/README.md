# Performance tests

How fast sonogram is, how much memory it uses and how smoothly it moves, measured in Chrome, Firefox and Safari on one Mac on 21 December 2026. The raw data and the scripts that produced it are in this folder.

## Results

All 400 runs finished, and the Mac was not in use during any of them. Figures are medians for the default SIMD build unless noted. The [full tables](results/mac/README.md) add the spread and every case.

| 60-minute file | Chrome 159 | Firefox 162 | Safari 26.6 | Target |
| --- | ---: | ---: | ---: | ---: |
| First columns on screen | 0.10 s | 0.15 s | 0.16 s | about 2 s |
| Whole file done | 4.1 s | 4.5 s | 4.3 s | none |
| Peak memory added | 865 MB | 1,175 MB | 732 MB | about 1,000 MB |
| Frames on time at 60 fps, worst test | 100% | 100% | 97.6% | 95% |

### Speed

![Time to load a 60-minute MP3 with the SIMD and scalar builds](charts/speed.svg)

- The first columns appear in 0.10 to 0.16 s for both 10 and 60 minutes, so a longer file doesn't delay them.
- The SIMD build finishes a 60-minute file 28% to 34% sooner than the scalar one.
- Decoding takes slightly more time than the STFT in every browser.
- The same Rust code without a browser takes 0.43 s for 10 minutes. Chrome takes 0.73 s, which includes moving the results to the page.
- In Chrome, the format makes a small difference. Ten minutes take 0.67 to 0.76 s across the stereo files, and 0.55 s in mono.

### Memory

![Peak memory added by 1, 2 and 3-hour files](charts/memory.svg)

- Firefox is over the 1-hour target by about 18%. Chrome and Safari are under it.
- A 3-hour file loads in all three browsers, but adds 1.6 to 1.9 GB. That could be too much for a computer or phone with little memory.
- The spectrogram's textures account for much of this: by calculation, about 430 MB for each hour.

![Memory after opening the 60-minute file five times](charts/reopen.svg)

- Memory doesn't keep climbing when files are opened one after another. Firefox's goes up and down, and stays within about 80 MB of its first file at the highest.

### Smoothness

Frame times while moving around a 60-minute file. The table shows the share of frames that took no longer than one 60 fps frame, with 10% to spare.

| Motion | Chrome | Firefox | Safari |
| --- | ---: | ---: | ---: |
| Pan | 100.0% | 100.0% | 98.5% |
| Pan, log scale | 100.0% | 100.0% | 98.1% |
| Zoom | 100.0% | 100.0% | 99.0% |
| Zoom, log scale | 100.0% | 100.0% | 98.7% |
| Playback | 100.0% | 100.0% | 97.6% |
| Pan while loading | 100.0% | 100.0% | 99.4% |

- No frame took longer than 50 ms. The longest was 40 ms, in Safari.
- Chrome and Firefox drew about 120 frames a second, and Safari about 60, even when nothing was moving. Safari's rate is therefore its own limit and not sonogram's.
- The lowest single run was 95.4%, during playback in Safari.

### What these results don't cover

- **One Mac:** a fast one. Slower computers and phones will take longer and may run out of memory.
- **Synthetic audio:** real recordings may decode at a different speed.
- **Input and display delay:** see [Method](#method).

## Test conditions

| | |
| --- | --- |
| Mac | Apple M5 Pro, 15 CPU cores, 24 GB, model Mac17,9 |
| System | macOS 26.6.2, on mains power, no thermal warnings |
| Browsers | Chrome 159.0.8154.113, Firefox 162.0.1, Safari 26.6.2, in visible 1440 × 900 windows on the built-in display |
| App | Production build of commit `565bf24` |
| Files | Synthetic MP3s, 192 kbps, 44.1 kHz stereo, unless the name says otherwise |

Safari's memory tests were repeated the same evening. The first time, the script also counted WebKit processes that belonged to other apps. Those 20 runs were replaced, and [`run/memory.mjs`](run/memory.mjs) now counts only Safari's own.

## The scripts

The scripts test the production build in `web/dist` without changing it. A small script, [`run/probe.js`](run/probe.js), is added to the page to record times from outside the app. The suite needs Node 22 or later, `lame`, and the tools from the [main README](../README.md#run-and-build). It adds no packages.

## Before measuring

1. Build the app and the test files. The files take about 1.4 GB and are not in git. The 4 and 6-hour ones are only for the iPhone.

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

`node performance/run/summary.mjs` prints the results as tables, and `node performance/run/charts.mjs` redraws the charts.

## Running on an iPhone

The Mac serves a test page over Wi-Fi, and the page works through the jobs by itself and sends each result back. There is nothing to install on the phone. It has not been run on a phone yet, so there are no results.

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
- From iOS 27, Safari runs plain `http` pages [without its compiler](https://bugs.webkit.org/show_bug.cgi?id=324968), which made sonogram about 50 times slower than on the Mac. That is why the page uses `https`. It checks for this mode, and for Lockdown Mode, before it measures anything.
- Anyone on the same network can open the page while the script runs. It only offers sonogram and the synthetic test files.

`node performance/run/summary.mjs --iphone` prints the results as tables. The method below applies, with these differences:

- **Same page process:** each job loads the page again, but Safari itself isn't restarted.
- **Several motions per load:** panning and zooming share one load, and so do the five playback recordings.
- **Memory:** a web page can't read it. Instead, 2, 3, 4 and 6-hour files are loaded in turn until one fails twice.
- **Those long files are read from the Mac in 1 MB pieces.** Holding them in the page would use up the memory being tested. Their load times depend on the Wi-Fi, so they aren't reported.

## Method

- **Repeats:** 10 runs for speed, variety and native, 5 for memory and smoothness. Each round covers every case in a new random order.
- **Fresh start:** each run opens a new browser. Chrome and Firefox get a new profile, and Safari uses its automation window.
- **First columns:** from picking the file to the start of the frame after the first columns were drawn.
- **Memory:** macOS's physical footprint for all of the browser's processes, minus the same browser with sonogram open and no file. Readings take 0.1 to 0.25 s each, so a shorter spike can be missed.
- **Smoothness:** the page sends itself scroll and zoom events at a fixed speed and records the time between animation frames. That covers sonogram's own work, but not trackpad or display delay.
- **Conditions:** every run in `results/` records the app build, browser and macOS versions, test file checksum, load, power state, thermal warnings and whether the Mac was in use.
- **Test audio:** made by [`scripts/make-wav.mjs`](../scripts/make-wav.mjs) and encoded with lame, so it is synthetic unless a file name starts with `real/`.
