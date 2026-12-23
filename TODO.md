# To do

- [ ] **Measure the remaining published speeds again with the lookup table.** The "How fast?" panel is up to date for Chrome and Safari on the Mac. The other tables in both READMEs are from before the table, including Firefox and both iPhones (`node performance/run/suite.mjs speed`, `js` and `backends`, and `node performance/run/phone.mjs`).
- [ ] **Measure the published speeds again with the faster MP3 decoder.** The decoder is about twice as fast on the test files, but whole files haven't been timed with it. The "How fast?" panel and both READMEs still have the old figures.
- [ ] **Split MP3 decoding between workers.** In a test page, 4 workers decoded a 60-minute file in about 0.3 s instead of 0.9 s in Chrome (see `performance/decoder/README.md`). Check the memory on phones.
