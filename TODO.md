# To do

- [ ] **Measure the remaining published speeds again with the lookup table.** The "How fast?" panel is up to date for Chrome and Safari on the Mac. The other tables in both READMEs are from before the table, including Firefox and both iPhones (`node performance/run/suite.mjs speed`, `js` and `backends`, and `node performance/run/phone.mjs`).
- [ ] **Find out if reading the MP3 can be made faster.** Decoding runs in Wasm, and is most of the remaining time once WebGPU computes the STFT: in Chrome, about 33 ms of decoding against 8 ms of STFT for each minute of audio.
