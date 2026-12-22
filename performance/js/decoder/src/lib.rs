//! Sonogram's own MP3 decoder without the STFT, for testing a JavaScript STFT behind it.

use sonogram_core::decoder::Mp3Decoder;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Default)]
pub struct Decoder(Mp3Decoder);

#[wasm_bindgen]
impl Decoder {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Decoder {
        Decoder::default()
    }

    /// Mono samples that can be decoded so far.
    pub fn push(&mut self, bytes: &[u8]) -> Result<Vec<f32>, JsError> {
        let mut samples = Vec::new();
        self.0.push(bytes, &mut samples)?;
        Ok(samples)
    }

    pub fn finish(&mut self) -> Result<Vec<f32>, JsError> {
        let mut samples = Vec::new();
        self.0.finish(&mut samples)?;
        Ok(samples)
    }

    #[wasm_bindgen(getter)]
    pub fn sample_rate(&self) -> u32 {
        self.0.sample_rate().unwrap_or(0)
    }

    #[wasm_bindgen(getter)]
    pub fn total_samples(&self) -> f64 {
        self.0.total_samples().unwrap_or(0) as f64
    }
}
