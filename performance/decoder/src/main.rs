//! decoder-check compare <file.mp3>...       differences from Symphonia 0.5.5, sample by sample
//! decoder-check time <runs> <file.mp3>...   decode time of the app's decoder

use std::io::Cursor;
use std::time::Instant;

use spectrogram_core::decoder::Mp3Decoder;
use symphonia::core::audio::{AudioBufferRef, Signal};
use symphonia::core::codecs::{Decoder, DecoderOptions};
use symphonia::core::errors::Error;
use symphonia::core::formats::{FormatOptions, FormatReader};
use symphonia::core::io::MediaSourceStream;
use symphonia::default::{codecs::MpaDecoder, formats::MpaReader};

const SLICE_BYTES: usize = 1024 * 1024;

fn ours(bytes: &[u8]) -> Vec<f32> {
    let mut decoder = Mp3Decoder::new();
    let mut out = Vec::new();
    for slice in bytes.chunks(SLICE_BYTES) {
        decoder.push(slice, &mut out).expect("our decoder failed");
    }
    decoder.finish(&mut out).expect("our decoder failed");
    out
}

/// The average of the channels, and whether any channel was clipped at each sample.
fn reference(bytes: &[u8]) -> (Vec<f32>, Vec<bool>) {
    // Skip an ID3v2 tag like the app does.
    let mut start = 0;
    while bytes[start..].starts_with(b"ID3") {
        start += 10 + bytes[start + 6..start + 10].iter().fold(0, |n, b| n << 7 | *b as usize);
    }
    let source = MediaSourceStream::new(
        Box::new(Cursor::new(bytes[start..].to_vec())),
        Default::default(),
    );
    let options = FormatOptions { enable_gapless: true, ..Default::default() };
    let mut reader = MpaReader::try_new(source, &options).expect("not an MP3");
    let params = reader.tracks()[0].codec_params.clone();
    let mut decoder = MpaDecoder::try_new(&params, &DecoderOptions::default()).unwrap();
    let (mut out, mut clipped) = (Vec::new(), Vec::new());
    loop {
        let packet = match reader.next_packet() {
            Ok(packet) => packet,
            Err(Error::DecodeError(_)) => continue,
            Err(_) => return (out, clipped),
        };
        match decoder.decode(&packet) {
            Ok(AudioBufferRef::F32(buffer)) => {
                let channels = buffer.spec().channels.count();
                for i in 0..buffer.frames() {
                    let sum: f32 = (0..channels).map(|c| buffer.chan(c)[i]).sum();
                    out.push(sum / channels as f32);
                    clipped.push((0..channels).any(|c| buffer.chan(c)[i].abs() >= 1.0));
                }
            }
            _ => {
                out.resize(out.len() + packet.dur as usize, 0.0);
                clipped.resize(out.len(), false);
            }
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        ["compare", files @ ..] => {
            for file in files {
                let bytes = std::fs::read(file).expect("could not read the file");
                let (expected, clipped) = reference(&bytes);
                let actual = ours(&bytes);
                assert_eq!(actual.len(), expected.len(), "{file}: length");
                let (mut worst, mut noise, mut signal) = (0f32, 0f64, 0f64);
                for i in (0..actual.len()).filter(|&i| !clipped[i]) {
                    let difference = actual[i] - expected[i];
                    worst = worst.max(difference.abs());
                    noise += f64::from(difference).powi(2);
                    signal += f64::from(expected[i]).powi(2);
                }
                println!(
                    "{file}: {} samples, largest difference {worst:.2e}, {:.0} dB below the signal, {} clipped",
                    actual.len(),
                    10.0 * (signal / noise).log10(),
                    clipped.iter().filter(|&&c| c).count(),
                );
            }
        }
        ["time", runs, files @ ..] => {
            for file in files {
                let bytes = std::fs::read(file).expect("could not read the file");
                let mut times: Vec<f64> = (0..runs.parse().expect("runs must be a number"))
                    .map(|_| {
                        let began = Instant::now();
                        std::hint::black_box(ours(&bytes));
                        began.elapsed().as_secs_f64() * 1e3
                    })
                    .collect();
                times.sort_by(f64::total_cmp);
                println!("{file}: median {:.1} ms, fastest {:.1} ms", times[times.len() / 2], times[0]);
            }
        }
        _ => panic!("usage: decoder-check compare|time <runs> <file.mp3>..."),
    }
}
