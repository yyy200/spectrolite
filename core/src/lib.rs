//! Streaming MP3 decoding and STFT for the sonogram viewer.

pub mod decoder;
pub mod pyramid;
pub mod stft;

use wasm_bindgen::prelude::*;

use decoder::Mp3Decoder;
use pyramid::Pyramid;
use stft::Stft;

/// Constants the frontend needs to interpret blocks.
#[wasm_bindgen]
pub struct Layout {
    pub fft_size: usize,
    pub hop: usize,
    pub bins: usize,
    pub range_db: f32,
    pub tile_width: usize,
    pub levels: usize,
    pub level_factor: usize,
}

#[wasm_bindgen]
pub fn layout() -> Layout {
    Layout {
        fft_size: stft::FFT_SIZE,
        hop: stft::HOP,
        bins: stft::BINS,
        range_db: stft::RANGE_DB,
        tile_width: pyramid::TILE_WIDTH,
        levels: pyramid::LEVELS,
        level_factor: pyramid::FACTOR,
    }
}

/// A run of columns ready to be uploaded into one tile.
#[wasm_bindgen]
pub struct Block(pyramid::Block);

#[wasm_bindgen]
impl Block {
    #[wasm_bindgen(getter)]
    pub fn level(&self) -> usize {
        self.0.level
    }

    #[wasm_bindgen(getter)]
    pub fn start(&self) -> usize {
        self.0.start
    }

    #[wasm_bindgen(getter)]
    pub fn width(&self) -> usize {
        self.0.width
    }

    /// Consumes the block and returns its rows, DC first.
    pub fn into_data(self) -> Vec<u8> {
        self.0.data
    }
}

/// Turns MP3 bytes into spectrogram blocks.
///
/// Decoding and analysis are separate calls so that the caller can time them.
#[wasm_bindgen]
#[derive(Default)]
pub struct Analyzer {
    decoder: Mp3Decoder,
    stft: Stft,
    pyramid: Pyramid,
    samples: Vec<f32>,
    columns: Vec<u8>,
    decoded: u64,
    ended: bool,
}

#[wasm_bindgen]
impl Analyzer {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Analyzer {
        Analyzer::default()
    }

    /// Feeds the next slice of the file and decodes it.
    pub fn decode(&mut self, bytes: &[u8]) -> Result<(), JsError> {
        self.decoder.push(bytes, &mut self.samples)?;
        Ok(())
    }

    /// Decodes what is left after the last slice.
    pub fn finish(&mut self) -> Result<(), JsError> {
        self.decoder.finish(&mut self.samples)?;
        self.ended = true;
        Ok(())
    }

    /// Runs the STFT over everything decoded since the last call.
    pub fn analyze(&mut self) {
        self.stft.push(&self.samples, &mut self.columns);
        self.decoded += self.samples.len() as u64;
        self.samples.clear();
        if self.ended {
            self.stft.finish(&mut self.columns);
        }
        self.pyramid.push(&self.columns);
        self.columns.clear();
        if self.ended {
            self.pyramid.finish();
        }
    }

    /// Takes the next finished block, or `undefined` when more input is needed.
    pub fn next_block(&mut self) -> Option<Block> {
        self.pyramid.next_block().map(Block)
    }

    /// Sample rate in Hz, or 0 before the stream has been found.
    #[wasm_bindgen(getter)]
    pub fn sample_rate(&self) -> u32 {
        self.decoder.sample_rate().unwrap_or(0)
    }

    /// Samples analysed so far.
    #[wasm_bindgen(getter)]
    pub fn decoded_samples(&self) -> f64 {
        self.decoded as f64
    }

    /// Length from the file's header, or 0 if it has none.
    #[wasm_bindgen(getter)]
    pub fn total_samples(&self) -> f64 {
        self.decoder.total_samples().unwrap_or(0) as f64
    }
}
