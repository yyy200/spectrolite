//! Short-time Fourier transform producing quantized dB columns.

use std::f32::consts::PI;
use std::sync::Arc;

use realfft::{num_complex::Complex32, RealFftPlanner, RealToComplex};

pub const FFT_SIZE: usize = 2048;
pub const HOP: usize = 512;
/// Bins per column, from DC to Nyquist inclusive.
pub const BINS: usize = FFT_SIZE / 2 + 1;
/// Dynamic range kept after quantization. 0 is -90 dBFS or less, 255 is 0 dBFS or more.
pub const RANGE_DB: f32 = 90.0;

/// Streaming STFT. Column `i` is centred on sample `i * HOP`.
pub struct Stft {
    fft: Arc<dyn RealToComplex<f32>>,
    /// Hann window, scaled so that a full-scale sine has magnitude 1.
    window: Vec<f32>,
    /// Samples not yet consumed. Starts with half a window of silence.
    pending: Vec<f32>,
    /// Real samples pushed so far.
    samples: usize,
    columns: usize,
    frame: Vec<f32>,
    spectrum: Vec<Complex32>,
    scratch: Vec<Complex32>,
    quantizer: Quantizer,
}

impl Default for Stft {
    fn default() -> Self {
        Self::new()
    }
}

impl Stft {
    pub fn new() -> Self {
        let fft = RealFftPlanner::<f32>::new().plan_fft_forward(FFT_SIZE);
        // The periodic Hann window sums to N / 2, and a sine splits its energy over +f and -f,
        // so a full-scale sine peaks at N / 4 before scaling.
        let scale = 4.0 / FFT_SIZE as f32;
        let window = (0..FFT_SIZE)
            .map(|n| scale * 0.5 * (1.0 - (2.0 * PI * n as f32 / FFT_SIZE as f32).cos()))
            .collect();
        Stft {
            window,
            pending: vec![0.0; FFT_SIZE / 2],
            samples: 0,
            columns: 0,
            frame: fft.make_input_vec(),
            spectrum: fft.make_output_vec(),
            scratch: fft.make_scratch_vec(),
            quantizer: Quantizer::new(),
            fft,
        }
    }

    /// Carries on after `columns` finished columns out of `samples` samples. `pending` starts where
    /// the next column's window does.
    pub fn resume(columns: usize, samples: usize, pending: &[f32]) -> Self {
        Stft { pending: pending.to_vec(), samples, columns, ..Self::new() }
    }

    /// Adds mono samples and appends every completed column to `out`, `BINS` bytes each.
    pub fn push(&mut self, samples: &[f32], out: &mut Vec<u8>) {
        self.samples += samples.len();
        self.pending.extend_from_slice(samples);
        self.run(out);
    }

    /// Pads the end with silence so that every sample is covered by a centred column.
    pub fn finish(&mut self, out: &mut Vec<u8>) {
        if self.samples == 0 {
            return;
        }
        let total = (self.samples - 1) / HOP + 1;
        let missing = total.saturating_sub(self.columns);
        if missing > 0 {
            let needed = (missing - 1) * HOP + FFT_SIZE;
            let len = self.pending.len().max(needed);
            self.pending.resize(len, 0.0);
            self.run(out);
        }
    }

    fn run(&mut self, out: &mut Vec<u8>) {
        let mut pos = 0;
        while self.pending.len() - pos >= FFT_SIZE {
            let input = &self.pending[pos..pos + FFT_SIZE];
            for ((dst, x), w) in self.frame.iter_mut().zip(input).zip(&self.window) {
                *dst = x * w;
            }
            self.fft
                .process_with_scratch(&mut self.frame, &mut self.spectrum, &mut self.scratch)
                .expect("buffer sizes match the plan");
            out.extend(self.spectrum.iter().map(|c| self.quantizer.get(c.norm_sqr())));
            self.columns += 1;
            pos += HOP;
        }
        self.pending.drain(..pos);
    }
}

/// Maps a magnitude (1.0 = full scale) to 0..=255 over the top `RANGE_DB` decibels.
fn quantize(magnitude: f32) -> u8 {
    let db = 20.0 * (magnitude + 1e-10).log10();
    // Float to int casts saturate, which does the clamping.
    ((db + RANGE_DB) * (255.0 / RANGE_DB) + 0.5) as u8
}

/// Mantissa bits that pick a table entry. Entries are at most 0.4 levels wide, so none of them
/// holds more than one change of level.
const MANTISSA_BITS: u32 = 5;
const SHIFT: u32 = f32::MANTISSA_DIGITS - 1 - MANTISSA_BITS;
/// Powers of 2^-30 (-90.3 dB) or less are level 0, and powers of 1 or more are level 255.
const LOW: u32 = (127 - 30) << 23;
const HIGH: u32 = 127 << 23;
const ENTRIES: usize = ((HIGH - LOW) >> SHIFT) as usize + 1;

/// Gives the same levels as `quantize` for a squared magnitude, without a logarithm or a root.
struct Quantizer {
    /// Level at the start of each entry. The exponent and top mantissa bits are the index.
    levels: [u8; ENTRIES],
    /// Smallest power above each level.
    next: [f32; 256],
}

impl Quantizer {
    fn new() -> Self {
        let level = |bits: u32| quantize(f32::from_bits(bits).sqrt());
        let mut next = [f32::INFINITY; 256];
        let mut from = LOW;
        for (i, next) in next.iter_mut().enumerate().take(255) {
            // Bisects the bit patterns, which are in the same order as the floats.
            let mut to = HIGH;
            while from < to {
                let middle = from + (to - from) / 2;
                if usize::from(level(middle)) > i {
                    to = middle;
                } else {
                    from = middle + 1;
                }
            }
            *next = f32::from_bits(from);
        }
        let levels = std::array::from_fn(|i| level(LOW + ((i as u32) << SHIFT)));
        Quantizer { levels, next }
    }

    #[inline]
    fn get(&self, power: f32) -> u8 {
        let index = (power.to_bits().clamp(LOW, HIGH) - LOW) >> SHIFT;
        let level = self.levels[index as usize];
        level + u8::from(power >= self.next[usize::from(level)])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f64 = 44_100.0;

    fn analyse(samples: &[f32]) -> Vec<Vec<u8>> {
        let mut stft = Stft::new();
        let mut out = Vec::new();
        stft.push(samples, &mut out);
        stft.finish(&mut out);
        out.chunks(BINS).map(<[u8]>::to_vec).collect()
    }

    fn peak(column: &[u8]) -> usize {
        let max = *column.iter().max().unwrap();
        let ties: Vec<usize> = (0..BINS).filter(|&i| column[i] == max).collect();
        ties[ties.len() / 2]
    }

    fn sine(freq: f64, amplitude: f64, len: usize) -> Vec<f32> {
        (0..len)
            .map(|n| (amplitude * (std::f64::consts::TAU * freq * n as f64 / RATE).sin()) as f32)
            .collect()
    }

    #[test]
    fn sine_peaks_at_expected_bin() {
        let expected = (1000.0 / RATE * FFT_SIZE as f64).round() as usize;
        assert_eq!(expected, 46);
        let columns = analyse(&sine(1000.0, 0.5, RATE as usize));
        // Skip the edge columns, where the window overlaps the padding.
        for column in &columns[2..columns.len() - 2] {
            assert_eq!(peak(column), expected);
        }
    }

    #[test]
    fn chirp_moves_one_bin_per_column() {
        // Rises by one bin width per hop, so column i peaks at START + i.
        const START: f64 = 100.0;
        const COLUMNS: usize = 600;
        let bin = 1.0 / FFT_SIZE as f64;
        let samples: Vec<f32> = (0..COLUMNS * HOP)
            .map(|n| {
                let n = n as f64;
                let cycles = bin * (START * n + n * n / (2.0 * HOP as f64));
                (0.5 * (std::f64::consts::TAU * cycles).sin()) as f32
            })
            .collect();
        let columns = analyse(&samples);
        assert_eq!(columns.len(), COLUMNS);
        for (i, column) in columns.iter().enumerate().take(COLUMNS - 2).skip(2) {
            let expected = START as usize + i;
            assert!(peak(column).abs_diff(expected) <= 1, "column {i}: {}", peak(column));
        }
        let moved = peak(&columns[COLUMNS - 10]) - peak(&columns[10]);
        assert!(moved.abs_diff(COLUMNS - 20) <= 1);
    }

    #[test]
    fn levels_are_calibrated() {
        // Exactly on a bin centre, so there is no scalloping loss.
        let freq = 100.0 * RATE / FFT_SIZE as f64;
        for (amplitude, db) in [(1.0, 0.0), (0.1, -20.0), (0.001, -60.0)] {
            let columns = analyse(&sine(freq, amplitude, 8192));
            let expected = (db + RANGE_DB) * 255.0 / RANGE_DB;
            assert!((f32::from(columns[8][100]) - expected).abs() <= 1.0);
        }
        assert!(analyse(&vec![0.0; 8192]).iter().flatten().all(|&v| v == 0));
    }

    #[test]
    fn table_matches_the_logarithm() {
        let quantizer = Quantizer::new();
        let check = |bits: u32| {
            let power = f32::from_bits(bits);
            let (table, exact) = (quantizer.get(power), quantize(power.sqrt()));
            assert_eq!(table, exact, "power {power:e}");
        };
        // Every 101st float from 0 to 2^10, then all of those around each change of level.
        (0..137 << 23).step_by(101).for_each(check);
        for next in &quantizer.next[..255] {
            (next.to_bits() - 100..next.to_bits() + 100).for_each(check);
        }
    }

    #[test]
    fn chunk_size_does_not_change_the_result() {
        let samples = sine(3210.0, 0.7, 20_001);
        let whole = analyse(&samples).concat();
        for size in [1, 511, 1152, 5000] {
            let mut stft = Stft::new();
            let mut out = Vec::new();
            for chunk in samples.chunks(size) {
                stft.push(chunk, &mut out);
            }
            stft.finish(&mut out);
            assert_eq!(out, whole, "chunk size {size}");
        }
    }

    #[test]
    fn resuming_does_not_change_the_result() {
        let samples = sine(3210.0, 0.7, 20_001);
        let whole = analyse(&samples).concat();
        for columns in [0, 1, 7] {
            // What another implementation holds after that many columns of the first 9000 samples.
            let padded = [vec![0.0; FFT_SIZE / 2], samples[..9000].to_vec()].concat();
            let mut stft = Stft::resume(columns, 9000, &padded[columns * HOP..]);
            let mut out = whole[..columns * BINS].to_vec();
            stft.push(&samples[9000..], &mut out);
            stft.finish(&mut out);
            assert_eq!(out, whole, "after {columns} columns");
        }
    }

    #[test]
    fn column_count_covers_the_input() {
        for (len, columns) in [(0, 0), (1, 1), (512, 1), (513, 2), (5120, 10)] {
            assert_eq!(analyse(&vec![0.0; len]).len(), columns, "{len} samples");
        }
    }
}
