# To do

- [ ] **Measure the published speeds again with the lookup table.** The Rust STFT now looks up its levels in a table (`Quantizer` in `core/src/stft.rs`), with exactly the same output. Before and after on the Mac, for a 60-minute file with SIMD (medians of 5 loads): Chrome 4.17 s and 3.23 s, Safari 4.34 s and 3.46 s, Firefox 4.60 s and 3.64 s. The STFT itself takes 48% to 51% less time with SIMD. The figures in both READMEs and in `web/src/speed.ts` are from before this change, and the JavaScript version they compare with still computes the logarithm.
- [ ] **Find out if reading the MP3 can be made faster.** Decoding runs in Wasm, and is most of the remaining time once WebGPU computes the STFT: in Chrome, about 33 ms of decoding against 8 ms of STFT for each minute of audio.
