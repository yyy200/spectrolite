// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

//! Local addition, not part of Symphonia: hybrid and polyphase synthesis on four lanes at a time.
//!
//! The arithmetic is the same as in `hybrid_synthesis` and `crate::synthesis`. The IMDCT handles
//! four sub-bands at once and the DCT four time slots, so neither has to shuffle within a vector.

use super::common::BlockType;
use super::hybrid_synthesis::{imdct12_win, imdct36, IMDCT_WINDOWS};
use super::GranuleChannel;
use crate::synthesis::SYNTHESIS_D;

/// Sub-band samples in time order: `[slot][sub-band]`.
pub type Slot = [f32; 32];

#[cfg(target_feature = "simd128")]
mod lanes {
    use std::arch::wasm32::*;
    use std::ops::{Add, Mul, Neg, Sub};

    #[derive(Copy, Clone)]
    pub struct F4(v128);

    impl F4 {
        #[inline(always)]
        pub fn splat(x: f32) -> F4 {
            F4(f32x4_splat(x))
        }
        #[inline(always)]
        pub fn load(x: &[f32]) -> F4 {
            let x = &x[..4];
            F4(f32x4(x[0], x[1], x[2], x[3]))
        }
        #[inline(always)]
        pub fn store(self, out: &mut [f32]) {
            let out = &mut out[..4];
            out[0] = f32x4_extract_lane::<0>(self.0);
            out[1] = f32x4_extract_lane::<1>(self.0);
            out[2] = f32x4_extract_lane::<2>(self.0);
            out[3] = f32x4_extract_lane::<3>(self.0);
        }
        #[inline(always)]
        pub fn transpose([a, b, c, d]: [F4; 4]) -> [F4; 4] {
            let ab_lo = i32x4_shuffle::<0, 4, 1, 5>(a.0, b.0);
            let ab_hi = i32x4_shuffle::<2, 6, 3, 7>(a.0, b.0);
            let cd_lo = i32x4_shuffle::<0, 4, 1, 5>(c.0, d.0);
            let cd_hi = i32x4_shuffle::<2, 6, 3, 7>(c.0, d.0);
            [
                F4(i64x2_shuffle::<0, 2>(ab_lo, cd_lo)),
                F4(i64x2_shuffle::<1, 3>(ab_lo, cd_lo)),
                F4(i64x2_shuffle::<0, 2>(ab_hi, cd_hi)),
                F4(i64x2_shuffle::<1, 3>(ab_hi, cd_hi)),
            ]
        }
    }

    impl Add for F4 {
        type Output = F4;
        #[inline(always)]
        fn add(self, o: F4) -> F4 {
            F4(f32x4_add(self.0, o.0))
        }
    }
    impl Sub for F4 {
        type Output = F4;
        #[inline(always)]
        fn sub(self, o: F4) -> F4 {
            F4(f32x4_sub(self.0, o.0))
        }
    }
    impl Mul for F4 {
        type Output = F4;
        #[inline(always)]
        fn mul(self, o: F4) -> F4 {
            F4(f32x4_mul(self.0, o.0))
        }
    }
    impl Neg for F4 {
        type Output = F4;
        #[inline(always)]
        fn neg(self) -> F4 {
            F4(f32x4_neg(self.0))
        }
    }
}

/// Plain arrays, which the compiler turns into vector code where the target has it.
#[cfg(not(target_feature = "simd128"))]
mod lanes {
    use std::ops::{Add, Mul, Neg, Sub};

    #[derive(Copy, Clone)]
    #[repr(align(16))]
    pub struct F4([f32; 4]);

    impl F4 {
        #[inline(always)]
        pub fn splat(x: f32) -> F4 {
            F4([x; 4])
        }
        #[inline(always)]
        pub fn load(x: &[f32]) -> F4 {
            let x = &x[..4];
            F4([x[0], x[1], x[2], x[3]])
        }
        #[inline(always)]
        pub fn store(self, out: &mut [f32]) {
            out[..4].copy_from_slice(&self.0);
        }
        #[inline(always)]
        pub fn transpose([a, b, c, d]: [F4; 4]) -> [F4; 4] {
            let (a, b, c, d) = (a.0, b.0, c.0, d.0);
            [
                F4([a[0], b[0], c[0], d[0]]),
                F4([a[1], b[1], c[1], d[1]]),
                F4([a[2], b[2], c[2], d[2]]),
                F4([a[3], b[3], c[3], d[3]]),
            ]
        }
    }

    impl Add for F4 {
        type Output = F4;
        #[inline(always)]
        fn add(self, o: F4) -> F4 {
            let (a, b) = (self.0, o.0);
            F4([a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]])
        }
    }
    impl Sub for F4 {
        type Output = F4;
        #[inline(always)]
        fn sub(self, o: F4) -> F4 {
            let (a, b) = (self.0, o.0);
            F4([a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]])
        }
    }
    impl Mul for F4 {
        type Output = F4;
        #[inline(always)]
        fn mul(self, o: F4) -> F4 {
            let (a, b) = (self.0, o.0);
            F4([a[0] * b[0], a[1] * b[1], a[2] * b[2], a[3] * b[3]])
        }
    }
    impl Neg for F4 {
        type Output = F4;
        #[inline(always)]
        fn neg(self) -> F4 {
            let a = self.0;
            F4([-a[0], -a[1], -a[2], -a[3]])
        }
    }
}

use lanes::F4;

/// IMDCT, windowing, overlap-add and frequency inversion for one granule.
pub fn hybrid(
    channel: &GranuleChannel,
    samples: &[f32; 576],
    overlap: &mut [Slot; 18],
    out: &mut [Slot],
) {
    let out = &mut out[..18];
    let sb_limit = (channel.rzero + 17) / 18;

    // The first sub-band that is only the overlap of the last granule.
    let empty_from = match channel.block_type {
        BlockType::Short { is_mixed } => {
            let sb_split = if is_mixed { 2 } else { 0 };
            for sb in 0..sb_limit {
                let mut x = [0f32; 18];
                let mut tail = [0f32; 18];
                x.copy_from_slice(&samples[18 * sb..18 * sb + 18]);
                for t in 0..18 {
                    tail[t] = overlap[t][sb];
                }
                if sb < sb_split {
                    imdct36::imdct36(&mut x, &IMDCT_WINDOWS[0], &mut tail);
                }
                else {
                    imdct12_win(&mut x, &IMDCT_WINDOWS[2], &mut tail);
                }
                for t in 0..18 {
                    out[t][sb] = x[t];
                    overlap[t][sb] = tail[t];
                }
            }
            sb_limit
        }
        block_type => {
            let window: &[f32; 36] = match block_type {
                BlockType::Start => &IMDCT_WINDOWS[1],
                BlockType::End => &IMDCT_WINDOWS[3],
                _ => &IMDCT_WINDOWS[0],
            };
            // Sub-bands past the limit are zero, so rounding up to a whole vector is harmless.
            let groups = (sb_limit + 3) / 4;
            for group in 0..groups {
                imdct36_x4(4 * group, samples, window, overlap, out);
            }
            4 * groups
        }
    };
    for (out, overlap) in out.iter_mut().zip(overlap.iter_mut()) {
        out[empty_from..].copy_from_slice(&overlap[empty_from..]);
        overlap[empty_from..].fill(0.0);
    }

    for slot in out.iter_mut().skip(1).step_by(2) {
        for pair in slot.chunks_exact_mut(2) {
            pair[1] = -pair[1];
        }
    }
}

/// `imdct36` for sub-bands `sb..sb + 4`.
#[inline(always)]
fn imdct36_x4(
    sb: usize,
    samples: &[f32; 576],
    window: &[f32; 36],
    overlap: &mut [Slot; 18],
    out: &mut [Slot],
) {
    let mut x = [F4::splat(0.0); 18];
    let bands = &samples[18 * sb..18 * sb + 72];
    for k in (0..16).step_by(4) {
        let columns = F4::transpose([
            F4::load(&bands[k..]),
            F4::load(&bands[18 + k..]),
            F4::load(&bands[36 + k..]),
            F4::load(&bands[54 + k..]),
        ]);
        x[k..k + 4].copy_from_slice(&columns);
    }
    x[16] = F4::load(&[bands[16], bands[34], bands[52], bands[70]]);
    x[17] = F4::load(&[bands[17], bands[35], bands[53], bands[71]]);

    let dct = dct_iv(&x);
    for i in 0..18 {
        let value = if i < 9 { dct[9 + i] } else { -dct[26 - i] };
        let last = F4::load(&overlap[i][sb..]);
        (last + value * F4::splat(window[i])).store(&mut out[i][sb..]);
        let value = if i < 9 { -dct[8 - i] } else { -dct[i - 9] };
        (value * F4::splat(window[18 + i])).store(&mut overlap[i][sb..]);
    }
}

#[inline(always)]
fn dct_iv(x: &[F4; 18]) -> [F4; 18] {
    let mut scaled = *x;
    for (x, &scale) in scaled.iter_mut().zip(&imdct36::DCT_IV_SCALE) {
        *x = *x * F4::splat(scale);
    }
    let mut y = sdct_ii_18(&scaled);
    let half = F4::splat(0.5);
    y[0] = y[0] * half;
    for i in 1..18 {
        y[i] = y[i] * half - y[i - 1];
    }
    y
}

#[inline(always)]
fn sdct_ii_18(x: &[F4; 18]) -> [F4; 18] {
    let mut even = [F4::splat(0.0); 9];
    let mut odd = even;
    for i in 0..9 {
        even[i] = x[i] + x[17 - i];
        odd[i] = F4::splat(imdct36::SDCT_II_SCALE[i]) * (x[i] - x[17 - i]);
    }
    let even = sdct_ii_9(&even);
    let odd = sdct_ii_9(&odd);
    let mut y = [F4::splat(0.0); 18];
    y[0] = even[0];
    y[1] = odd[0];
    for i in 1..9 {
        y[2 * i] = even[i];
        y[2 * i + 1] = odd[i] - y[2 * i - 1];
    }
    y
}

#[inline(always)]
fn sdct_ii_9(x: &[F4; 9]) -> [F4; 9] {
    let d = |i: usize| F4::splat(imdct36::SDCT_II_9_D[i]);
    let two = F4::splat(2.0);

    let a01 = x[3] + x[5];
    let a02 = x[3] - x[5];
    let a03 = x[6] + x[2];
    let a04 = x[6] - x[2];
    let a05 = x[1] + x[7];
    let a06 = x[1] - x[7];
    let a07 = x[8] + x[0];
    let a08 = x[8] - x[0];

    let a09 = x[4] + a05;
    let a10 = a01 + a03;
    let a11 = a10 + a07;
    let a12 = a03 - a07;
    let a13 = a01 - a07;
    let a14 = a01 - a03;
    let a15 = a02 - a04;
    let a16 = a15 + a08;
    let a17 = a04 + a08;
    let a18 = a02 - a08;
    let a19 = a02 + a04;
    let a20 = two * x[4] - a05;

    let m1 = d(0) * a06;
    let m2 = d(1) * a12;
    let m3 = d(2) * a13;
    let m4 = d(3) * a14;
    let m5 = d(0) * a16;
    let m6 = d(4) * a17;
    let m7 = d(5) * a18;
    let m8 = d(6) * a19;

    let a21 = a20 + m2;
    let a22 = a20 - m2;
    let a23 = a20 + m3;
    let a24 = m1 + m6;
    let a25 = m1 - m6;
    let a26 = m1 + m7;

    [
        a09 + a11,
        m8 - a26,
        m4 - a21,
        m5,
        a22 - m3,
        a25 - m7,
        a11 - two * a09,
        a24 + m8,
        a23 + m4,
    ]
}

/// The last 16 DCT outputs. Symphonia keeps 64 values for each, half of them copies.
pub struct Synthesis {
    v_vec: [[f32; 64]; 16],
    v_front: usize,
}

impl Synthesis {
    pub fn new() -> Synthesis {
        Synthesis { v_vec: [[0.0; 64]; 16], v_front: 0 }
    }

    /// Polyphase synthesis: each slot becomes 32 samples of `out`.
    pub fn run(&mut self, slots: &[Slot], out: &mut [f32]) {
        for (slots, out) in slots.chunks(4).zip(out.chunks_mut(128)) {
            let mut x = [F4::splat(0.0); 32];
            for (sb, x) in (0..32).step_by(4).zip(x.chunks_exact_mut(4)) {
                let mut rows = [F4::splat(0.0); 4];
                for (row, slot) in rows.iter_mut().zip(slots) {
                    *row = F4::load(&slot[sb..]);
                }
                x.copy_from_slice(&F4::transpose(rows));
            }
            let dct = dct32(&x);
            let mut rows = [[0f32; 32]; 4];
            for (sb, dct) in (0..32).step_by(4).zip(dct.chunks_exact(4)) {
                let columns = F4::transpose([dct[0], dct[1], dct[2], dct[3]]);
                for (row, column) in rows.iter_mut().zip(columns.iter()) {
                    column.store(&mut row[sb..]);
                }
            }
            for (d, out) in rows.iter().zip(out.chunks_exact_mut(32)) {
                self.push(d);
                self.window(out);
                self.v_front = (self.v_front + 15) & 0xf;
            }
        }
    }

    /// Puts a DCT into the front of the queue. See `crate::synthesis::synthesis` for the mapping.
    #[inline(always)]
    fn push(&mut self, d: &[f32; 32]) {
        let v = &mut self.v_vec[self.v_front];
        for i in 1..16 {
            v[48 - i] = -d[i];
            v[48 + i] = -d[i];
            v[i] = d[16 + i];
            v[32 - i] = -d[16 + i];
        }
        v[0] = d[16];
        v[16] = 0.0;
        v[32] = -d[16];
        v[48] = -d[0];
    }

    #[inline(always)]
    fn window(&self, out: &mut [f32]) {
        for (i, out) in (0..32).step_by(4).zip(out.chunks_exact_mut(4)) {
            let mut sum = F4::splat(0.0);
            for j in 0..8 {
                let v0 = &self.v_vec[(self.v_front + 2 * j) & 0xf];
                let v1 = &self.v_vec[(self.v_front + 2 * j + 1) & 0xf];
                sum = sum + F4::load(&v0[i..]) * F4::load(&SYNTHESIS_D[64 * j + i..]);
                sum = sum + F4::load(&v1[32 + i..]) * F4::load(&SYNTHESIS_D[64 * j + 32 + i..]);
            }
            sum.store(out);
        }
    }
}

/// Lee's recursive DCT, with the same constants as `crate::synthesis::dct32`.
macro_rules! dct {
    ($name:ident, $half:ident, $n:literal, $cos:expr) => {
        #[inline(always)]
        fn $name(x: &[F4; $n]) -> [F4; $n] {
            const COS: [f32; $n / 2] = $cos;
            let mut a = [F4::splat(0.0); $n / 2];
            let mut b = a;
            for i in 0..$n / 2 {
                a[i] = x[i] + x[$n - 1 - i];
                b[i] = (x[i] - x[$n - 1 - i]) * F4::splat(COS[i]);
            }
            let a = $half(&a);
            let b = $half(&b);
            let mut y = [F4::splat(0.0); $n];
            for i in 0..$n / 2 - 1 {
                y[2 * i] = a[i];
                y[2 * i + 1] = b[i] + b[i + 1];
            }
            y[$n - 2] = a[$n / 2 - 1];
            y[$n - 1] = b[$n / 2 - 1];
            y
        }
    };
}

#[inline(always)]
fn dct2(x: &[F4; 2]) -> [F4; 2] {
    [x[0] + x[1], (x[0] - x[1]) * F4::splat(std::f32::consts::FRAC_1_SQRT_2)]
}

dct!(dct4, dct2, 4, [0.541_196_100_146_197_0, 1.306_562_964_876_376_4]);
dct!(dct8, dct4, 8, [
    0.509_795_579_104_159_2,
    0.601_344_886_935_045_3,
    0.899_976_223_136_415_6,
    2.562_915_447_741_505_5,
]);
dct!(dct16, dct8, 16, [
    0.502_419_286_188_155_7,
    0.522_498_614_939_688_9,
    0.566_944_034_816_357_7,
    0.646_821_783_359_990_1,
    0.788_154_623_451_250_2,
    1.060_677_685_990_347_1,
    1.722_447_098_238_334_2,
    5.101_148_618_689_155_3,
]);
dct!(dct32, dct16, 32, [
    0.500_602_998_235_196_3,
    0.505_470_959_897_543_6,
    0.515_447_309_922_624_6,
    0.531_042_591_089_784_1,
    0.553_103_896_034_444_5,
    0.582_934_968_206_133_9,
    0.622_504_123_035_664_8,
    0.674_808_341_455_005_7,
    0.744_536_271_002_298_6,
    0.839_349_645_415_526_8,
    0.972_568_237_861_960_8,
    1.169_439_933_432_884_7,
    1.484_164_616_314_166_2,
    2.057_781_009_953_410_8,
    3.407_608_418_468_719_0,
    10.190_008_123_548_032_9,
]);

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layer3::hybrid_synthesis as scalar;
    use crate::synthesis;

    /// Runs random granules of every block type through both versions.
    #[test]
    fn matches_the_scalar_code() {
        let mut seed = 1u32;
        let mut random = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 8) as f32 / (1 << 24) as f32 - 0.5
        };
        let blocks = [
            BlockType::Long,
            BlockType::Start,
            BlockType::Short { is_mixed: false },
            BlockType::Short { is_mixed: true },
            BlockType::End,
        ];
        let mut overlap = [[0f32; 18]; 32];
        let mut state = synthesis::SynthesisState::default();
        let mut slot_overlap = [[0f32; 32]; 18];
        let mut slot_state = Synthesis::new();
        for n in 0..200 {
            let rzero = [576, 300, 37, 0][n / 5 % 4];
            let channel =
                GranuleChannel { block_type: blocks[n % 5], rzero, ..Default::default() };
            let mut samples = [0f32; 576];
            samples[..rzero].iter_mut().for_each(|x| *x = random() * 0.02);

            let mut slots = [[0f32; 32]; 18];
            hybrid(&channel, &samples, &mut slot_overlap, &mut slots);
            let mut actual = [0f32; 576];
            slot_state.run(&slots, &mut actual);

            scalar::hybrid_synthesis(&channel, &mut overlap, &mut samples);
            scalar::frequency_inversion(&mut samples);
            let mut expected = [0f32; 576];
            synthesis::synthesis(&mut state, 18, &samples, &mut expected);

            for (a, e) in actual.iter().zip(&expected) {
                assert!((a - e).abs() < 1e-6, "granule {}: {} and {}", n, a, e);
            }
        }
    }
}
