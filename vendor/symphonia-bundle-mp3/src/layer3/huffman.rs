//! Local addition, not part of Symphonia: a faster reader for the Huffman coded samples.
//!
//! Every code, its extra bits and its signs fit in one 64-bit load, so there is one load and one
//! bounds check for each pair (or quad) of samples, instead of one for each field.

use std::cmp::min;
use std::io;

use symphonia_core::errors::Result;

use lazy_static::lazy_static;

use super::codebooks::{mpeg_gen_value, CODEBOOK_LINBITS, MPEG_QUADS_TABLES, MPEG_TABLES};
use super::requantize::REQUANTIZE_POW43;
use super::GranuleChannel;

/// Codes up to this long are found with one lookup.
const FIRST_BITS: u32 = 9;

/// Entries are `value << 8 | length`. In a first-level entry for longer codes, `value` is where the
/// second level starts and the length is `JUMP | index bits`.
struct Table {
    entries: Vec<u32>,
}

const JUMP: u32 = 0x80;

impl Table {
    fn new(codes: &[u32], lens: &[u8], wrap: u16) -> Table {
        let mut entries = vec![0u32; 1 << FIRST_BITS];
        // The longest code behind each first-level entry decides the size of its second level.
        let mut longest = vec![0u32; 1 << FIRST_BITS];
        for (&code, &len) in codes.iter().zip(lens) {
            let len = u32::from(len);
            if len > FIRST_BITS {
                let first = (code >> (len - FIRST_BITS)) as usize;
                longest[first] = longest[first].max(len - FIRST_BITS);
            }
        }
        for (first, &bits) in longest.iter().enumerate() {
            if bits > 0 {
                entries[first] = (entries.len() as u32) << 8 | JUMP | bits;
                entries.resize(entries.len() + (1 << bits), 0);
            }
        }
        for (i, (&code, &len)) in codes.iter().zip(lens).enumerate() {
            let entry = u32::from(mpeg_gen_value(i as u16, wrap)) << 8 | u32::from(len);
            let len = u32::from(len);
            let (start, spare) = if len <= FIRST_BITS {
                ((code << (FIRST_BITS - len)) as usize, FIRST_BITS - len)
            }
            else {
                let jump = entries[(code >> (len - FIRST_BITS)) as usize];
                let spare = (jump & 0x7f) - (len - FIRST_BITS);
                let index = (code & ((1 << (len - FIRST_BITS)) - 1)) << spare;
                (((jump >> 8) + index) as usize, spare)
            };
            entries[start..start + (1 << spare)].fill(entry);
        }
        Table { entries }
    }

    /// Looks up the code at the top of `bits` and returns its value and length.
    #[inline(always)]
    fn find(&self, bits: u64) -> (u32, u32) {
        let mut entry = self.entries[(bits >> (64 - FIRST_BITS)) as usize];
        if entry & JUMP != 0 {
            let index = (bits << FIRST_BITS) >> (64 - (entry & 0x7f));
            entry = self.entries[(entry >> 8) as usize + index as usize];
        }
        (entry >> 8, entry & 0xff)
    }
}

lazy_static! {
    static ref PAIRS: Vec<Table> =
        MPEG_TABLES.iter().map(|t| Table::new(t.codes, t.lens, t.wrap)).collect();
    static ref QUADS: Vec<Table> =
        MPEG_QUADS_TABLES.iter().map(|t| Table::new(t.codes, t.lens, t.wrap)).collect();
}

/// The 64 bits at bit position `pos`, of which at least the first 57 are valid. Reads zeros after
/// the end of `data`.
#[inline(always)]
fn load(data: &[u8], pos: usize) -> u64 {
    let byte = pos >> 3;
    let bits = match data.get(byte..byte + 8) {
        Some(bytes) => u64::from_be_bytes([
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        ]),
        None => load_end(data, byte),
    };
    bits << (pos & 7)
}

#[cold]
fn load_end(data: &[u8], byte: usize) -> u64 {
    (byte..byte + 8).fold(0, |n, i| n << 8 | u64::from(data.get(i).copied().unwrap_or(0)))
}

/// `magnitude` with the sign from the top bit of `bits`, and how many bits the sign takes: none for
/// a zero.
#[inline(always)]
fn signed(magnitude: f32, bits: u64) -> (f32, u32) {
    let present = (magnitude != 0.0) as u32;
    let sign = (bits >> 63) as u32 & present;
    (f32::from_bits(magnitude.to_bits() | sign << 31), present)
}

/// The same as `requantize::read_huffman_samples`, for the bits of `data` starting at `start`.
pub(super) fn read_huffman_samples(
    data: &[u8],
    start: usize,
    channel: &GranuleChannel,
    part3_bits: u32,
    buf: &mut [f32; 576],
) -> Result<usize> {
    if part3_bits == 0 {
        buf.fill(0.0);
        return Ok(0);
    }

    let pow43: &[f32; 8207] = &REQUANTIZE_POW43;
    let pairs: &[Table] = &PAIRS;
    let end = start + part3_bits as usize;
    let mut pos = start;
    let mut i = 0;

    let big_values_len = min(576, 2 * channel.big_values as usize);
    let regions = [
        min(channel.region1_start, big_values_len),
        min(channel.region2_start, big_values_len),
        big_values_len,
    ];

    for (&region_end, &table_select) in regions.iter().zip(&channel.table_select) {
        let table_select = usize::from(table_select);
        let table = match table_select {
            // Tables 4 and 14 don't exist, and table 0 has no codes: all of its samples are 0.
            0 | 4 | 14 => {
                if i < region_end {
                    buf[i..region_end].fill(0.0);
                    i = region_end;
                }
                continue;
            }
            1..=15 => &pairs[table_select],
            16..=23 => &pairs[16],
            _ => &pairs[17],
        };
        let linbits = CODEBOOK_LINBITS[table_select & 31];

        if i >= region_end {
            continue;
        }
        let mut done = 0;
        for pair in buf[i..region_end].chunks_exact_mut(2) {
            if pos >= end {
                break;
            }
            let mut bits = load(data, pos);
            let (value, len) = table.find(bits);
            bits <<= len;
            let mut used = len;
            for (sample, value) in pair.iter_mut().zip([value >> 4, value & 0xf].iter()) {
                let mut value = *value;
                if value == 15 && linbits > 0 {
                    value += (bits >> (64 - linbits)) as u32;
                    bits <<= linbits;
                    used += linbits;
                }
                let (x, sign_len) = signed(pow43[value as usize], bits);
                *sample = x;
                bits <<= sign_len;
                used += sign_len;
            }
            pos += used as usize;
            done += 2;
        }
        i += done;
    }

    let quads = &QUADS[usize::from(channel.count1table_select & 1)];
    while i <= 572 && pos < end {
        let mut bits = load(data, pos);
        let (value, len) = quads.find(bits);
        bits <<= len;
        let mut used = len;
        for (k, sample) in buf[i..i + 4].iter_mut().enumerate() {
            let (x, sign_len) = signed(((value >> (3 - k)) & 1) as f32, bits);
            *sample = x;
            bits <<= sign_len;
            used += sign_len;
        }
        pos += used as usize;
        i += 4;
    }

    // Reading past the end of the data is an error, as it is in Symphonia's bit reader.
    if pos.max(end) > data.len() * 8 {
        return Err(io::Error::new(io::ErrorKind::Other, "unexpected end of bitstream").into());
    }
    // Undo the last quad if it came from stuffing bits. See `requantize::read_huffman_samples`.
    if pos > end && i > big_values_len {
        i -= 4;
    }
    buf[i..].fill(0.0);
    Ok(i)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_code_is_found() {
        let tables = MPEG_TABLES.iter().zip(PAIRS.iter()).map(|(t, p)| (t.codes, t.lens, t.wrap, p));
        let quads =
            MPEG_QUADS_TABLES.iter().zip(QUADS.iter()).map(|(t, p)| (t.codes, t.lens, t.wrap, p));
        for (codes, lens, wrap, table) in tables.chain(quads) {
            for (i, (&code, &len)) in codes.iter().zip(lens).enumerate() {
                // Whatever follows the code must not matter.
                for tail in [0, u64::MAX >> len].iter() {
                    let bits = u64::from(code) << (64 - u32::from(len)) | tail;
                    let expected = u32::from(mpeg_gen_value(i as u16, wrap));
                    assert_eq!(table.find(bits), (expected, u32::from(len)));
                }
            }
        }
    }
}
