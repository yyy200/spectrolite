# To do

- [ ] **Measure the remaining published speeds again with the lookup table and the faster MP3 decoder.** The "How fast?" panel is up to date for Chrome and Safari on the Mac. The other tables in both READMEs are from before both, including Firefox and both iPhones (`node performance/run/suite.mjs speed`, `js` and `backends`, and `node performance/run/phone.mjs`).
- [ ] **Split MP3 decoding between workers.** In a test page, 4 workers decoded a 60-minute file in about 0.3 s instead of 0.9 s in Chrome (see `performance/decoder/README.md`). Check the memory on phones.
- [ ] **Use a recording of Youssef's piano playing as the sample song.** For now the sample is only set up locally, with "Kažu" by Dubioza kolektiv. To publish one, allow `web/public/sample.mp3` in `.gitignore`, keep the file small, and set `VITE_SAMPLE` in the `build:gpu` script.
