//! Push-style MP3 decoding on top of Symphonia's pull-style reader.
//!
//! Symphonia reads from a blocking source and drops a partly read frame when the source runs dry.
//! So input goes into a queue, and the reader only runs while the queue holds more than any single
//! frame needs. The rest waits for more input or for `finish`.

use std::collections::VecDeque;
use std::fmt;
use std::io::{self, Read, Seek, SeekFrom};
use std::sync::{Arc, Mutex};

use symphonia::core::audio::{AudioBufferRef, Signal};
use symphonia::core::codecs::{Decoder, DecoderOptions};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::{FormatOptions, FormatReader};
use symphonia::core::io::{MediaSource, MediaSourceStream};
use symphonia::default::codecs::MpaDecoder;
use symphonia::default::formats::MpaReader;

/// Queue level below which the reader waits. The largest MPEG audio frame is under 3 KB.
const LOW_WATER: usize = 16 * 1024;
/// Bytes to collect before the first attempt to find the audio stream.
const FIRST_OPEN: usize = 64 * 1024;
/// Give up if there is no MPEG audio within this many bytes after the tags.
const MAX_OPEN: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecodeError {
    NotMp3,
    Decoder(String),
}

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DecodeError::NotMp3 => write!(f, "no MP3 audio found in this file"),
            DecodeError::Decoder(message) => write!(f, "MP3 decoder failed: {message}"),
        }
    }
}

impl std::error::Error for DecodeError {}

/// Byte queue shared between the decoder and the source that Symphonia owns.
#[derive(Clone, Default)]
struct ByteQueue(Arc<Mutex<VecDeque<u8>>>);

impl ByteQueue {
    fn push(&self, bytes: &[u8]) {
        self.0.lock().unwrap().extend(bytes);
    }

    fn len(&self) -> usize {
        self.0.lock().unwrap().len()
    }
}

impl Read for ByteQueue {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.0.lock().unwrap().read(buf)
    }
}

impl Seek for ByteQueue {
    fn seek(&mut self, _: SeekFrom) -> io::Result<u64> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "stream is forward only"))
    }
}

impl MediaSource for ByteQueue {
    fn is_seekable(&self) -> bool {
        false
    }

    fn byte_len(&self) -> Option<u64> {
        None
    }
}

struct Stream {
    queue: ByteQueue,
    reader: MpaReader,
    decoder: MpaDecoder,
    sample_rate: u32,
    total_samples: Option<u64>,
}

pub struct Mp3Decoder {
    /// Bytes seen before the stream was opened, with ID3v2 tags removed.
    head: Vec<u8>,
    /// Bytes of an ID3v2 tag still to be dropped.
    skip: usize,
    /// True once `head` is known to start after the last ID3v2 tag.
    past_tags: bool,
    next_open: usize,
    finished: bool,
    stream: Option<Stream>,
}

impl Default for Mp3Decoder {
    fn default() -> Self {
        Self::new()
    }
}

impl Mp3Decoder {
    pub fn new() -> Self {
        Mp3Decoder {
            head: Vec::new(),
            skip: 0,
            past_tags: false,
            next_open: FIRST_OPEN,
            finished: false,
            stream: None,
        }
    }

    /// Sample rate in Hz, once the stream has been found.
    pub fn sample_rate(&self) -> Option<u32> {
        self.stream.as_ref().map(|s| s.sample_rate)
    }

    /// Length in samples per channel, if the file's Xing or VBRI header gives it.
    pub fn total_samples(&self) -> Option<u64> {
        self.stream.as_ref().and_then(|s| s.total_samples)
    }

    /// Feeds file bytes and appends the mono samples that can be decoded so far.
    pub fn push(&mut self, bytes: &[u8], out: &mut Vec<f32>) -> Result<(), DecodeError> {
        if let Some(stream) = &self.stream {
            stream.queue.push(bytes);
        } else {
            let dropped = self.skip.min(bytes.len());
            self.skip -= dropped;
            self.head.extend_from_slice(&bytes[dropped..]);
            self.try_open()?;
        }
        self.decode(out)
    }

    /// Signals the end of the file and decodes what is left.
    pub fn finish(&mut self, out: &mut Vec<f32>) -> Result<(), DecodeError> {
        self.finished = true;
        if self.stream.is_none() {
            self.try_open()?;
        }
        self.decode(out)
    }

    fn try_open(&mut self) -> Result<(), DecodeError> {
        self.strip_tags();
        if !self.finished && (!self.past_tags || self.head.len() < self.next_open) {
            return Ok(());
        }
        // A failed attempt consumes its input, so it works on a copy.
        let queue = ByteQueue::default();
        queue.push(&self.head);
        let source = MediaSourceStream::new(Box::new(queue.clone()), Default::default());
        let options = FormatOptions { enable_gapless: true, ..Default::default() };
        let reader = match MpaReader::try_new(source, &options) {
            Ok(reader) => reader,
            Err(_) if self.finished || self.head.len() >= MAX_OPEN => {
                return Err(DecodeError::NotMp3);
            }
            Err(_) => {
                self.next_open = self.head.len() * 2;
                return Ok(());
            }
        };
        let params = reader.tracks()[0].codec_params.clone();
        let decoder = MpaDecoder::try_new(&params, &DecoderOptions::default())
            .map_err(|e| DecodeError::Decoder(e.to_string()))?;
        self.head = Vec::new();
        self.stream = Some(Stream {
            queue,
            reader,
            decoder,
            sample_rate: params.sample_rate.ok_or(DecodeError::NotMp3)?,
            total_samples: params.n_frames,
        });
        Ok(())
    }

    /// Drops ID3v2 tags without buffering them, since cover art can take megabytes.
    fn strip_tags(&mut self) {
        while !self.past_tags && self.skip == 0 {
            if self.head.len() < 10 {
                return;
            }
            if !self.head.starts_with(b"ID3") {
                self.past_tags = true;
                return;
            }
            let size = self.head[6..10].iter().fold(0, |n, b| (n << 7) | usize::from(b & 0x7f));
            let footer = if self.head[5] & 0x10 != 0 { 10 } else { 0 };
            let tag = 10 + size + footer;
            let dropped = tag.min(self.head.len());
            self.head.drain(..dropped);
            self.skip = tag - dropped;
        }
    }

    fn decode(&mut self, out: &mut Vec<f32>) -> Result<(), DecodeError> {
        let Some(stream) = &mut self.stream else {
            return Ok(());
        };
        while self.finished || stream.queue.len() >= LOW_WATER {
            let packet = match stream.reader.next_packet() {
                Ok(packet) => packet,
                // Out of data: the real end, or a long run of junk before the next frame.
                Err(SymphoniaError::IoError(_)) => break,
                Err(SymphoniaError::DecodeError(_)) => continue,
                Err(e) => return Err(DecodeError::Decoder(e.to_string())),
            };
            match stream.decoder.decode(&packet) {
                Ok(AudioBufferRef::F32(buffer)) => {
                    let channels = buffer.spec().channels.count();
                    let start = out.len();
                    out.extend_from_slice(buffer.chan(0));
                    if channels > 1 {
                        for c in 1..channels {
                            for (sum, x) in out[start..].iter_mut().zip(buffer.chan(c)) {
                                *sum += x;
                            }
                        }
                        let gain = 1.0 / channels as f32;
                        out[start..].iter_mut().for_each(|x| *x *= gain);
                    }
                }
                Ok(_) => return Err(DecodeError::Decoder("unexpected sample format".into())),
                // Keep the timeline intact by replacing a damaged frame with silence.
                Err(SymphoniaError::DecodeError(_) | SymphoniaError::IoError(_)) => {
                    out.resize(out.len() + packet.dur() as usize, 0.0);
                }
                Err(e) => return Err(DecodeError::Decoder(e.to_string())),
            }
        }
        Ok(())
    }
}
