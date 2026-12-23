//! Streaming MP3 decoding and STFT for the spectrolite viewer.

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

/// Turns MP3 bytes into mono samples.
#[wasm_bindgen]
#[derive(Default)]
pub struct Decoder {
    decoder: Mp3Decoder,
    samples: Vec<f32>,
}

#[wasm_bindgen]
impl Decoder {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Decoder {
        Decoder::default()
    }

    /// Feeds the next slice of the file and decodes it.
    pub fn decode(&mut self, bytes: &[u8]) -> Result<(), JsError> {
        self.decoder.push(bytes, &mut self.samples)?;
        Ok(())
    }

    /// Decodes what is left after the last slice.
    pub fn finish(&mut self) -> Result<(), JsError> {
        self.decoder.finish(&mut self.samples)?;
        Ok(())
    }

    /// Takes everything decoded since the last call.
    pub fn take_samples(&mut self) -> Vec<f32> {
        // The next slice needs about as much room as this one.
        let next = Vec::with_capacity(self.samples.len());
        std::mem::replace(&mut self.samples, next)
    }

    /// Sample rate in Hz, or 0 before the stream has been found.
    #[wasm_bindgen(getter)]
    pub fn sample_rate(&self) -> u32 {
        self.decoder.sample_rate().unwrap_or(0)
    }

    /// Length from the file's header, or 0 if it has none.
    #[wasm_bindgen(getter)]
    pub fn total_samples(&self) -> f64 {
        self.decoder.total_samples().unwrap_or(0) as f64
    }
}

/// Collects dB columns computed elsewhere into blocks.
#[wasm_bindgen]
#[derive(Default)]
pub struct Tiles(Pyramid);

#[wasm_bindgen]
impl Tiles {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Tiles {
        Tiles::default()
    }

    /// Adds columns that start `stride` bytes apart, which may be more than one column's length.
    pub fn push(&mut self, columns: &[u8], stride: usize) {
        for column in columns.chunks(stride) {
            self.0.push(&column[..stft::BINS]);
        }
    }

    /// Completes the coarse levels after the last column.
    pub fn finish(&mut self) {
        self.0.finish();
    }

    /// Takes the next finished block, or `undefined` when more input is needed.
    pub fn next_block(&mut self) -> Option<Block> {
        self.0.next_block().map(Block)
    }
}

/// Turns mono samples into blocks.
#[wasm_bindgen]
#[derive(Default)]
pub struct Analyzer {
    stft: Stft,
    pyramid: Pyramid,
    columns: Vec<u8>,
}

#[wasm_bindgen]
impl Analyzer {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Analyzer {
        Analyzer::default()
    }

    /// Carries on from another STFT that stopped after `columns` columns, all of them in `tiles`.
    /// `pending` are the samples from the start of the next column's window, and `samples` is
    /// how many were received in total.
    pub fn resume(tiles: Tiles, columns: usize, samples: usize, pending: &[f32]) -> Analyzer {
        Analyzer {
            stft: Stft::resume(columns, samples, pending),
            pyramid: tiles.0,
            columns: Vec::new(),
        }
    }

    /// Runs the STFT over the next samples.
    pub fn analyze(&mut self, samples: &[f32]) {
        self.stft.push(samples, &mut self.columns);
        self.flush();
    }

    /// Analyses what is left after the last samples.
    pub fn finish(&mut self) {
        self.stft.finish(&mut self.columns);
        self.flush();
        self.pyramid.finish();
    }

    /// Takes the next finished block, or `undefined` when more input is needed.
    pub fn next_block(&mut self) -> Option<Block> {
        self.pyramid.next_block().map(Block)
    }

    fn flush(&mut self) {
        self.pyramid.push(&self.columns);
        self.columns.clear();
    }
}
