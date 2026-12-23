use spectrogram_core::decoder::{DecodeError, Mp3Decoder};
use spectrogram_core::stft::{Stft, BINS};

/// Six seconds of a 1 kHz stereo sine at half scale, 128 kbps with a LAME tag.
const SINE: &[u8] = include_bytes!("fixtures/sine-1khz.mp3");
const SAMPLES: usize = 6 * 44_100;

fn decode(bytes: &[u8], chunk: usize) -> Result<(Mp3Decoder, Vec<f32>), DecodeError> {
    let mut decoder = Mp3Decoder::new();
    let mut out = Vec::new();
    for part in bytes.chunks(chunk) {
        decoder.push(part, &mut out)?;
    }
    decoder.finish(&mut out)?;
    Ok((decoder, out))
}

fn id3(size: usize) -> Vec<u8> {
    let mut tag = b"ID3\x04\x00\x00".to_vec();
    tag.extend([21, 14, 7, 0].map(|shift| (size >> shift & 0x7f) as u8));
    // 0xff bytes look like frame sync, so the tag must really be skipped.
    tag.resize(10 + size, 0xff);
    tag
}

#[test]
fn decodes_with_the_right_length_and_level() {
    let (decoder, samples) = decode(SINE, SINE.len()).unwrap();
    assert_eq!(decoder.sample_rate(), Some(44_100));
    assert_eq!(decoder.total_samples(), Some(SAMPLES as u64));
    assert_eq!(samples.len(), SAMPLES);
    let middle = &samples[44_100..5 * 44_100];
    let rms = (middle.iter().map(|x| x * x).sum::<f32>() / middle.len() as f32).sqrt();
    // LAME attenuates its input by 0.95. Its own decoder gives the same 0.3359.
    assert!((rms - 0.95 * 0.5 / 2f32.sqrt()).abs() < 0.001, "rms {rms}");
    // In phase with the source, so the encoder delay was trimmed exactly.
    let source = |n: usize| (std::f32::consts::TAU * ((n * 1000 % 44_100) as f32 / 44_100.0)).sin();
    let dot: f32 = middle.iter().enumerate().map(|(i, x)| x * source(44_100 + i)).sum();
    let correlation = dot / middle.len() as f32 / (rms * 0.5f32.sqrt());
    assert!(correlation > 0.999, "correlation {correlation}");
}

#[test]
fn slicing_does_not_change_the_output() {
    let (_, whole) = decode(SINE, SINE.len()).unwrap();
    for chunk in [1, 417, 1000, 65_536] {
        let (_, sliced) = decode(SINE, chunk).unwrap();
        assert!(sliced == whole, "chunk size {chunk}");
    }
}

#[test]
fn starts_decoding_before_the_end() {
    let mut decoder = Mp3Decoder::new();
    let mut out = Vec::new();
    decoder.push(&SINE[..70_000], &mut out).unwrap();
    // Up to 48 KB (3 s) may still sit in the queue and in Symphonia's read-ahead buffer.
    assert!(out.len() > 44_100, "{} samples", out.len());
}

#[test]
fn skips_id3_tags_of_any_size() {
    let (_, plain) = decode(SINE, SINE.len()).unwrap();
    for size in [0, 5000, 300_000] {
        let file = [id3(size), id3(20), SINE.to_vec()].concat();
        let (_, tagged) = decode(&file, 50_000).unwrap();
        assert!(tagged == plain, "tag size {size}");
    }
}

#[test]
fn damaged_frames_keep_the_timeline() {
    let mut file = SINE.to_vec();
    // Corrupt frame bodies but leave the headers alone: 417 or 418 bytes per frame.
    let mut pos = 40_000;
    while !(file[pos] == 0xff && file[pos + 1] == 0xfb) {
        pos += 1;
    }
    file[pos + 4..pos + 200].fill(0x55);
    let (_, samples) = decode(&file, 10_000).unwrap();
    assert_eq!(samples.len(), SAMPLES);
}

#[test]
fn rejects_files_that_are_not_mp3() {
    for bytes in [vec![], vec![0; 100], b"RIFF....WAVE".repeat(20_000)] {
        assert!(matches!(decode(&bytes, 65_536), Err(DecodeError::NotMp3)));
    }
}

#[test]
fn sine_survives_the_whole_pipeline() {
    let (_, samples) = decode(SINE, 65_536).unwrap();
    let mut stft = Stft::new();
    let mut columns = Vec::new();
    stft.push(&samples, &mut columns);
    stft.finish(&mut columns);
    let column = &columns[200 * BINS..201 * BINS];
    let peak = (0..BINS).max_by_key(|&i| column[i]).unwrap();
    assert_eq!(peak, 46);
}

/// The average of the channels from the unchanged Symphonia, and whether a channel was clipped.
fn symphonia(bytes: &'static [u8]) -> Vec<(f32, bool)> {
    use symphonia::core::audio::{AudioBufferRef, Signal};
    use symphonia::core::codecs::Decoder;
    use symphonia::core::formats::{FormatOptions, FormatReader};
    use symphonia::core::io::MediaSourceStream;

    let source = Box::new(std::io::Cursor::new(bytes));
    let source = MediaSourceStream::new(source, Default::default());
    let options = FormatOptions { enable_gapless: true, ..Default::default() };
    let mut reader = symphonia::default::formats::MpaReader::try_new(source, &options).unwrap();
    let params = reader.tracks()[0].codec_params.clone();
    let mut decoder =
        symphonia::default::codecs::MpaDecoder::try_new(&params, &Default::default()).unwrap();
    let mut out = Vec::new();
    while let Ok(packet) = reader.next_packet() {
        let AudioBufferRef::F32(buffer) = decoder.decode(&packet).unwrap() else { panic!() };
        let channels = buffer.spec().channels.count();
        for i in 0..buffer.frames() {
            let samples = (0..channels).map(|c| buffer.chan(c)[i]);
            let clipped = samples.clone().any(|x| x.abs() >= 1.0);
            out.push((samples.sum::<f32>() / channels as f32, clipped));
        }
    }
    out
}

/// The decoder mixes to mono before the synthesis, which mustn't change the result.
#[test]
fn matches_unchanged_symphonia() {
    const STEREO: &[u8] = include_bytes!("fixtures/stereo.mp3");
    const MID_SIDE: &[u8] = include_bytes!("fixtures/mid-side.mp3");
    for bytes in [SINE, STEREO, MID_SIDE] {
        let expected = symphonia(bytes);
        let (_, actual) = decode(bytes, 65_536).unwrap();
        assert_eq!(actual.len(), expected.len());
        for (i, (a, (e, clipped))) in actual.iter().zip(expected).enumerate() {
            assert!(clipped || (a - e).abs() < 1e-5, "sample {i}: {a} and {e}");
        }
    }
}
