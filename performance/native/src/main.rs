//! Runs spectrolite's analysis natively, with the same steps as web/src/worker.ts.
//! Prints one JSON object per run: spectrogram-native-bench <file.mp3> <runs>

use std::hint::black_box;
use std::time::{Duration, Instant};

const SLICE_BYTES: usize = 1024 * 1024;

fn main() {
    let mut args = std::env::args().skip(1);
    let (Some(path), Some(runs)) = (args.next(), args.next()) else {
        panic!("usage: spectrogram-native-bench <file.mp3> <runs>");
    };
    let bytes = std::fs::read(path).expect("could not read the file");
    let runs: usize = runs.parse().expect("runs must be a number");

    for _ in 0..runs {
        let began = Instant::now();
        let mut decoder = spectrogram_core::Decoder::new();
        let mut analyzer = spectrogram_core::Analyzer::new();
        let mut decoded = 0;
        let (mut decode, mut stft) = (Duration::ZERO, Duration::ZERO);
        let slices = bytes.chunks(SLICE_BYTES);
        let last = slices.len() - 1;
        for (i, slice) in slices.enumerate() {
            let t0 = Instant::now();
            assert!(decoder.decode(slice).is_ok(), "decoding failed");
            if i == last {
                assert!(decoder.finish().is_ok(), "decoding failed");
            }
            let samples = decoder.take_samples();
            decoded += samples.len();
            let t1 = Instant::now();
            analyzer.analyze(&samples);
            if i == last {
                analyzer.finish();
            }
            stft += t1.elapsed();
            decode += t1 - t0;
            while let Some(block) = analyzer.next_block() {
                black_box(block.into_data());
            }
        }
        let minutes = decoded as f64 / f64::from(decoder.sample_rate()) / 60.0;
        println!(
            r#"{{"build":"native","minutes":{minutes},"decodeMs":{},"stftMs":{},"totalMs":{}}}"#,
            decode.as_secs_f64() * 1e3,
            stft.as_secs_f64() * 1e3,
            began.elapsed().as_secs_f64() * 1e3,
        );
    }
}
