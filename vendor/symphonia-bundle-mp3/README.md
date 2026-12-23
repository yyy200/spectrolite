# Local copy of symphonia-bundle-mp3 0.5.5

A copy of Symphonia's MP3 decoder with changes that make it faster for this app, which only needs the average of the channels. The license is still MPL 2.0, so changes to these files have to stay public. Each change is a Cargo feature, so that it can be measured or turned off on its own:

| Feature | Change |
| --- | --- |
| `pow2` | Scale factors come from a table instead of `powf`. The values are the same. |
| `huffman` | A new Huffman reader, in `src/layer3/huffman.rs`, loads the bits once for each pair of samples. The output is the same. Off, because it was slightly slower in V8. |
| `mono` | Layer 3 returns the average of the channels. They are added up before the IMDCT and synthesis, which then run once. In mid-side frames the side channel isn't decoded at all. Samples beyond full scale are no longer clipped. |
| `vector` | The IMDCT and synthesis, in `src/layer3/vector.rs`, work on four sub-bands or time slots at once. Includes `mono`. Only on in the SIMD build. |

`performance/decoder` compares the output with the original crate.

The original README follows.

# Symphonia MP3 (and MP1, MP2) Codec

[![Docs](https://docs.rs/symphonia-bundle-mp3/badge.svg)](https://docs.rs/symphonia-bundle-mp3)

MPEG-1 and MPEG-2 Layer I, II, III (MP1, MP2, MP3) decoder for Project Symphonia.

**Note:** This crate is part of Symphonia. Please use the [`symphonia`](https://crates.io/crates/symphonia) crate instead of this one directly.

## Support

This decoder implements Layer I, II, III of MPEG-1 Part 3 (ISO/IEC 11172-3), and all the extensions and enhancements defined in MPEG-2 Part 3 (ISO/IEC 13818-3).

## Conformance

The decoder will ideally conform to ISO/IEC 11172-4 and ISO/IEC 13818-4.

## License

Symphonia is provided under the MPL v2.0 license. Please refer to the LICENSE file for more details.

## Contributing

Symphonia is a free and open-source project that welcomes contributions! To get started, please read our [Contribution Guidelines](https://github.com/pdeljanov/Symphonia/tree/master/CONTRIBUTING.md).
