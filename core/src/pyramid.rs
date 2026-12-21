//! Collects dB columns into row-major texture blocks at several horizontal resolutions.
//!
//! An hour of audio is about 310,000 columns. Drawing that into a window needs prefiltered data,
//! or most columns would be skipped. Each level averages `FACTOR` columns of the level below.

use crate::stft::BINS;

pub const FACTOR: usize = 4;
pub const LEVELS: usize = 5;
/// Columns per texture tile. Blocks never cross a tile boundary.
pub const TILE_WIDTH: usize = 4096;

/// Columns `start..start + width` of one level, as `BINS` rows of `width` bytes, DC first.
#[derive(Debug, PartialEq, Eq)]
pub struct Block {
    pub level: usize,
    pub start: usize,
    pub width: usize,
    pub data: Vec<u8>,
}

#[derive(Default)]
struct Level {
    /// Finished columns not yet handed out, column-major.
    ready: Vec<u8>,
    emitted: usize,
    /// Running sum for the next column of the level above.
    sum: Vec<u16>,
    summed: usize,
}

pub struct Pyramid {
    levels: Vec<Level>,
}

impl Default for Pyramid {
    fn default() -> Self {
        Self::new()
    }
}

impl Pyramid {
    pub fn new() -> Self {
        let level = || Level { sum: vec![0; BINS], ..Default::default() };
        Pyramid { levels: (0..LEVELS).map(|_| level()).collect() }
    }

    /// Adds full-resolution columns, `BINS` bytes each.
    pub fn push(&mut self, columns: &[u8]) {
        for column in columns.chunks_exact(BINS) {
            self.add(0, column);
        }
    }

    /// Completes the averages that did not get `FACTOR` columns.
    pub fn finish(&mut self) {
        for level in 0..LEVELS - 1 {
            if self.levels[level].summed > 0 {
                self.carry(level);
            }
        }
    }

    fn add(&mut self, index: usize, column: &[u8]) {
        let level = &mut self.levels[index];
        level.ready.extend_from_slice(column);
        if index + 1 == LEVELS {
            return;
        }
        for (sum, &x) in level.sum.iter_mut().zip(column) {
            *sum += u16::from(x);
        }
        level.summed += 1;
        if level.summed == FACTOR {
            self.carry(index);
        }
    }

    fn carry(&mut self, index: usize) {
        let level = &mut self.levels[index];
        let count = level.summed as u16;
        let column: Vec<u8> = level.sum.iter().map(|&s| ((s + count / 2) / count) as u8).collect();
        level.sum.fill(0);
        level.summed = 0;
        self.add(index + 1, &column);
    }

    /// Takes the next block of finished columns, coarse levels last.
    pub fn next_block(&mut self) -> Option<Block> {
        let index = self.levels.iter().position(|l| !l.ready.is_empty())?;
        let level = &mut self.levels[index];
        let start = level.emitted;
        let width = (level.ready.len() / BINS).min(TILE_WIDTH - start % TILE_WIDTH);
        let mut data = vec![0; width * BINS];
        transpose(&level.ready[..width * BINS], width, &mut data);
        level.ready.drain(..width * BINS);
        level.emitted += width;
        Some(Block { level: index, start, width, data })
    }
}

/// Turns `width` columns of `BINS` bytes into `BINS` rows of `width` bytes.
fn transpose(columns: &[u8], width: usize, rows: &mut [u8]) {
    // Small squares keep both sides in cache.
    const SQUARE: usize = 32;
    for x0 in (0..width).step_by(SQUARE) {
        for y0 in (0..BINS).step_by(SQUARE) {
            for x in x0..(x0 + SQUARE).min(width) {
                for y in y0..(y0 + SQUARE).min(BINS) {
                    rows[y * width + x] = columns[x * BINS + y];
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drain(pyramid: &mut Pyramid) -> Vec<Block> {
        std::iter::from_fn(|| pyramid.next_block()).collect()
    }

    #[test]
    fn blocks_are_transposed() {
        let mut pyramid = Pyramid::new();
        let columns: Vec<u8> =
            (0..3 * BINS).map(|i| ((i / BINS) * 100 + (i % BINS) % 100) as u8).collect();
        pyramid.push(&columns);
        let block = pyramid.next_block().unwrap();
        assert_eq!((block.level, block.start, block.width), (0, 0, 3));
        assert_eq!(block.data[..6], [0, 100, 200, 1, 101, 201]);
        assert!(pyramid.next_block().is_none());
    }

    #[test]
    fn levels_average_and_round_up_at_the_end() {
        let mut pyramid = Pyramid::new();
        for value in [10, 20, 30, 40, 50, 70] {
            pyramid.push(&[value; BINS]);
        }
        pyramid.finish();
        let blocks = drain(&mut pyramid);
        assert_eq!(blocks.iter().map(|b| b.width).collect::<Vec<_>>(), [6, 2, 1, 1, 1]);
        assert_eq!(blocks[1].data[..2], [25, 60]);
        assert_eq!(blocks[4].data[0], 43);
    }

    #[test]
    fn blocks_stop_at_tile_boundaries() {
        let mut pyramid = Pyramid::new();
        pyramid.push(&vec![0; BINS * 4000]);
        drain(&mut pyramid);
        pyramid.push(&vec![0; BINS * 5000]);
        let spans: Vec<_> = drain(&mut pyramid)
            .iter()
            .filter(|b| b.level == 0)
            .map(|b| (b.start, b.width))
            .collect();
        assert_eq!(spans, [(4000, 96), (4096, 4096), (8192, 808)]);
    }
}
