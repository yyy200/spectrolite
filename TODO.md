# To do

- [ ] **Try a lookup table for the logarithm in the Rust STFT.** `quantize` in `core/src/stft.rs` calls `log10` for every value. In a quick test of the plain JavaScript version outside the browser, a table cut the STFT time by 30% to 40%. It hasn't been tried in Rust, where the gain may differ. Check that the output stays within 1 step of 255, and measure the SIMD and scalar builds before and after.
- [ ] **Find out if reading the MP3 can be made faster.** Decoding runs in Wasm, and is most of the remaining time once WebGPU computes the STFT: in Chrome, about 33 ms of decoding against 8 ms of STFT for each minute of audio.
