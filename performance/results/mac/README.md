# Full results on the Mac

Made by `node performance/run/summary.mjs`. Figures are medians, with the range of the middle half of the runs in brackets. The [performance README](../../README.md) explains the results, the test conditions and the method.

The first-columns time is blank where most runs have none: Safari often finishes a 1-minute file before it draws a frame.

## backends

| Browser | File | Backend | Decode, ms per minute | STFT, ms per minute | First columns, ms | Whole file, s | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chrome 159 | 1min | wasm | 100.8 (100.5 to 101.1) | 57.3 (56.7 to 57.8) | 153 (151 to 154) | 0.18 (0.17 to 0.18) | 10 | 0 |
| chrome 159 | 1min | wasm SIMD | 55.7 (55.1 to 56.1) | 45.3 (44.8 to 45.8) | 99 (97 to 101) | 0.12 (0.12 to 0.12) | 10 | 0 |
| chrome 159 | 1min | WebGPU | 59.3 (59.0 to 60.2) | 11.1 (10.7 to 11.8) | 77 (77 to 79) | 0.09 (0.09 to 0.10) | 10 | 0 |
| safari 26 | 1min | wasm | 122.5 (122.0 to 123.0) | 50.0 (50.0 to 50.0) |  | 0.20 (0.20 to 0.20) | 10 | 0 |
| safari 26 | 1min | wasm SIMD | 85.0 (85.0 to 85.0) | 36.0 (35.2 to 36.0) |  | 0.15 (0.15 to 0.15) | 10 | 0 |
| safari 26 | 1min | WebGPU | 82.5 (82.0 to 83.0) | 11.5 (11.0 to 12.0) |  | 0.13 (0.13 to 0.13) | 10 | 0 |
| chrome 159 | 10min | wasm | 52.7 (52.6 to 52.8) | 44.0 (43.9 to 44.1) | 152 (150 to 154) | 1.02 (1.02 to 1.03) | 10 | 0 |
| chrome 159 | 10min | wasm SIMD | 35.5 (35.2 to 35.6) | 31.7 (31.6 to 31.8) | 100 (100 to 102) | 0.73 (0.73 to 0.73) | 10 | 0 |
| chrome 159 | 10min | WebGPU | 36.2 (36.1 to 36.3) | 7.4 (7.2 to 7.7) | 79 (77 to 82) | 0.50 (0.50 to 0.50) | 10 | 0 |
| safari 26 | 10min | wasm | 64.5 (64.3 to 64.6) | 42.3 (41.8 to 42.4) | 215 (213 to 216) | 1.15 (1.15 to 1.16) | 10 | 0 |
| safari 26 | 10min | wasm SIMD | 40.7 (40.5 to 40.8) | 29.4 (29.3 to 29.6) | 166 (165 to 166) | 0.79 (0.78 to 0.79) | 10 | 0 |
| safari 26 | 10min | WebGPU | 43.6 (43.5 to 43.7) | 8.4 (8.3 to 8.5) | 150 (148 to 151) | 0.61 (0.59 to 0.62) | 10 | 0 |
| chrome 159 | 60min | wasm | 48.1 (47.9 to 48.2) | 42.8 (42.6 to 42.8) | 152 (150 to 154) | 5.72 (5.71 to 5.74) | 10 | 0 |
| chrome 159 | 60min | wasm SIMD | 33.0 (32.8 to 33.1) | 30.5 (30.3 to 30.6) | 100 (99 to 102) | 4.09 (4.06 to 4.09) | 10 | 0 |
| chrome 159 | 60min | WebGPU | 33.3 (33.1 to 33.5) | 7.5 (7.4 to 7.5) | 78 (76 to 80) | 2.72 (2.70 to 2.73) | 10 | 0 |
| safari 26 | 60min | wasm | 59.0 (58.7 to 59.2) | 41.5 (41.2 to 41.5) | 215 (214 to 216) | 6.45 (6.43 to 6.47) | 10 | 0 |
| safari 26 | 60min | wasm SIMD | 34.8 (34.6 to 34.9) | 29.0 (28.8 to 29.1) | 165 (164 to 166) | 4.25 (4.25 to 4.29) | 10 | 0 |
| safari 26 | 60min | WebGPU | 35.5 (35.3 to 35.6) | 8.1 (8.1 to 8.1) | 150 (147 to 150) | 2.95 (2.94 to 2.98) | 10 | 0 |

## js

The `js` build has the STFT and zoom levels in JavaScript, and the MP3 decoder in Wasm with SIMD.

| Browser | File | Build | Decode, ms per minute | STFT, ms per minute | First columns, ms | Whole file, s | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chrome 159 | 10min | js | 35.7 (35.6 to 35.8) | 59.1 (58.9 to 59.1) | 122 (121 to 127) | 1.02 (1.02 to 1.02) | 5 | 0 |
| chrome 159 | 10min | scalar | 52.9 (52.8 to 52.9) | 44.5 (44.4 to 44.5) | 150 (149 to 154) | 1.03 (1.03 to 1.03) | 5 | 0 |
| chrome 159 | 10min | simd | 35.0 (34.8 to 35.3) | 31.5 (31.4 to 31.9) | 101 (97 to 102) | 0.73 (0.72 to 0.73) | 5 | 0 |
| firefox 162 | 10min | js | 40.9 (40.9 to 42.0) | 53.0 (52.6 to 53.1) | 135 (131 to 135) | 1.03 (1.01 to 1.04) | 5 | 0 |
| firefox 162 | 10min | scalar | 61.9 (61.7 to 62.3) | 46.4 (46.3 to 46.4) | 210 (207 to 211) | 1.16 (1.16 to 1.17) | 5 | 0 |
| firefox 162 | 10min | simd | 39.8 (39.4 to 40.1) | 33.6 (33.3 to 33.8) | 137 (136 to 139) | 0.82 (0.81 to 0.82) | 5 | 0 |
| safari 26 | 10min | js | 40.1 (40.1 to 40.2) | 41.7 (41.6 to 41.9) | 179 (178 to 180) | 0.91 (0.91 to 0.92) | 5 | 0 |
| safari 26 | 10min | scalar | 64.9 (63.8 to 65.0) | 42.3 (42.1 to 42.4) | 214 (213 to 214) | 1.16 (1.15 to 1.16) | 5 | 0 |
| safari 26 | 10min | simd | 40.7 (40.6 to 40.8) | 29.5 (29.4 to 29.5) | 163 (162 to 164) | 0.79 (0.79 to 0.80) | 5 | 0 |
| chrome 159 | 60min | js | 33.7 (33.7 to 33.7) | 57.7 (57.5 to 57.8) | 122 (120 to 123) | 5.85 (5.84 to 5.86) | 5 | 0 |
| chrome 159 | 60min | scalar | 48.5 (48.3 to 48.7) | 43.2 (43.1 to 43.3) | 154 (153 to 155) | 5.78 (5.76 to 5.80) | 5 | 0 |
| chrome 159 | 60min | simd | 33.0 (32.9 to 33.1) | 30.7 (30.5 to 30.7) | 98 (98 to 99) | 4.10 (4.07 to 4.10) | 5 | 0 |
| firefox 162 | 60min | js | 38.1 (37.7 to 38.1) | 52.8 (52.7 to 52.9) | 132 (132 to 135) | 5.86 (5.81 to 5.91) | 5 | 0 |
| firefox 162 | 60min | scalar | 57.0 (56.5 to 57.2) | 42.8 (42.7 to 42.9) | 213 (211 to 213) | 6.35 (6.30 to 6.37) | 5 | 0 |
| firefox 162 | 60min | simd | 37.5 (37.3 to 37.5) | 32.3 (32.3 to 32.3) | 134 (134 to 139) | 4.54 (4.52 to 4.55) | 5 | 0 |
| safari 26 | 60min | js | 34.4 (34.3 to 34.4) | 40.5 (40.5 to 40.8) | 178 (175 to 180) | 4.91 (4.89 to 4.91) | 5 | 0 |
| safari 26 | 60min | scalar | 59.6 (59.5 to 60.0) | 42.2 (41.9 to 42.3) | 213 (212 to 215) | 6.51 (6.51 to 6.54) | 5 | 0 |
| safari 26 | 60min | simd | 35.3 (35.1 to 35.3) | 28.9 (28.9 to 28.9) | 162 (162 to 164) | 4.28 (4.27 to 4.33) | 5 | 0 |

## memory

| Browser | File | Browser before, MB | Added at peak, MB | Added when settled, MB | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- |
| chrome 159 | 60min | 309 (308 to 310) | 865 (862 to 866) | 705 (692 to 722) | 5 | 0 |
| firefox 162 | 60min | 883 (880 to 884) | 1175 (1167 to 1175) | 937 (937 to 937) | 5 | 0 |
| safari 26 | 60min | 325 (320 to 333) | 732 (718 to 741) | 661 (620 to 669) | 5 | 0 |
| chrome 159 | 120min | 310 (310 to 311) | 1364 (1359 to 1364) | 1210 (1209 to 1219) | 5 | 0 |
| firefox 162 | 120min | 887 (887 to 888) | 1527 (1526 to 1529) | 1302 (1301 to 1305) | 5 | 0 |
| safari 26 | 120min | 332 (330 to 335) | 1145 (1145 to 1147) | 1060 (1039 to 1061) | 5 | 0 |
| chrome 159 | 180min | 310 (309 to 310) | 1858 (1852 to 1861) | 1779 (1777 to 1803) | 5 | 0 |
| firefox 162 | 180min | 889 (882 to 895) | 1896 (1840 to 2100) | 1617 (1589 to 1630) | 5 | 0 |
| safari 26 | 180min | 335 (333 to 391) | 1623 (1612 to 1626) | 1551 (1512 to 1554) | 5 | 0 |
| chrome 159 | 240min | 305 (305 to 307) | 2367 (2358 to 2386) | 2170 (2165 to 2174) | 5 | 0 |
| firefox 162 | 240min | 843 (841 to 854) | 2507 (2455 to 2528) | 2171 (2138 to 2289) | 5 | 0 |
| safari 26 | 240min | 323 (321 to 332) | 2104 (2099 to 2106) | 1998 (1987 to 2031) | 5 | 1 |

## native

| Browser | File | Decode, ms per minute | STFT, ms per minute | First columns, ms | Whole file, s | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- | --- |
| native | 10min | 23.7 (23.7 to 23.8) | 17.6 (17.6 to 17.7) |  | 0.43 (0.43 to 0.44) | 10 | 0 |

## panel

The speeds in the app's "How fast?" panel, measured on 23 December 2026 after both versions got a lookup table for the logarithm. The other tables here are from before that.

| Browser | File | Build | Decode, ms per minute | STFT, ms per minute | First columns, ms | Whole file, s | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chrome 159 | 60min | js | 32.9 (32.8 to 33.2) | 42.7 (42.2 to 43.1) | 111 (110 to 111) | 4.90 (4.87 to 4.94) | 5 | 0 |
| chrome 159 | 60min | scalar | 48.5 (48.1 to 48.7) | 26.9 (26.9 to 27.0) | 147 (145 to 148) | 4.80 (4.78 to 4.82) | 5 | 0 |
| chrome 159 | 60min | simd | 33.1 (32.9 to 33.5) | 14.8 (14.7 to 14.9) | 85 (84 to 86) | 3.15 (3.13 to 3.18) | 5 | 0 |
| safari 26 | 60min | js | 34.1 (33.7 to 34.2) | 29.0 (28.8 to 29.3) | 158 (157 to 162) | 4.27 (4.27 to 4.31) | 5 | 0 |
| safari 26 | 60min | scalar | 59.5 (59.0 to 59.7) | 27.6 (27.6 to 27.7) | 188 (176 to 205) | 5.64 (5.63 to 5.68) | 5 | 0 |
| safari 26 | 60min | simd | 35.5 (35.3 to 35.6) | 15.0 (15.0 to 15.0) | 156 (155 to 156) | 3.39 (3.35 to 3.50) | 5 | 0 |

## reopen

| Browser | File | Settled after file 1, MB | Settled after file 2, MB | Settled after file 3, MB | Settled after file 4, MB | Settled after file 5, MB | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chrome 159 | 60min | 704 (693 to 706) | 864 (853 to 864) | 736 (732 to 739) | 673 (668 to 682) | 682 (680 to 694) | 5 | 0 |
| firefox 162 | 60min | 935 (935 to 936) | 1015 (1015 to 1016) | 779 (769 to 780) | 696 (692 to 701) | 958 (942 to 981) | 5 | 0 |
| safari 26 | 60min | 661 (569 to 678) | 574 (557 to 598) | 597 (570 to 604) | 551 (527 to 583) | 559 (550 to 583) | 5 | 0 |

## smoothness

| Browser | File | Motion | Scale | Idle frame, ms | Median frame, ms | 99th percentile, ms | Longest, ms | On time at 60 fps | Over 50 ms | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chrome 159 | 60min | loading | linear | 8.3 | 8.3 | 10.4 | 11.0 | 100.0% | 0 | 5 | 0 |
| chrome 159 | 60min | pan | linear | 8.3 | 8.3 | 10.4 | 17.1 | 100.0% | 0 | 5 | 0 |
| chrome 159 | 60min | pan | log | 8.3 | 8.3 | 10.3 | 17.1 | 100.0% | 0 | 5 | 0 |
| chrome 159 | 60min | playback | linear | 8.3 | 8.3 | 10.0 | 10.4 | 100.0% | 0 | 5 | 0 |
| chrome 159 | 60min | zoom | linear | 8.3 | 8.3 | 10.4 | 14.9 | 100.0% | 0 | 5 | 0 |
| chrome 159 | 60min | zoom | log | 8.3 | 8.3 | 10.4 | 18.7 | 100.0% | 0 | 5 | 0 |
| firefox 162 | 60min | loading | linear | 8.3 | 8.3 | 8.8 | 10.3 | 100.0% | 0 | 5 | 0 |
| firefox 162 | 60min | pan | linear | 8.3 | 8.3 | 10.2 | 18.6 | 100.0% | 0 | 5 | 0 |
| firefox 162 | 60min | pan | log | 8.3 | 8.3 | 10.2 | 18.9 | 100.0% | 0 | 5 | 0 |
| firefox 162 | 60min | playback | linear | 8.3 | 8.3 | 10.2 | 10.4 | 100.0% | 0 | 5 | 0 |
| firefox 162 | 60min | zoom | linear | 8.3 | 8.3 | 10.2 | 17.9 | 100.0% | 0 | 5 | 0 |
| firefox 162 | 60min | zoom | log | 8.3 | 8.3 | 10.2 | 18.4 | 100.0% | 0 | 5 | 0 |
| safari 26 | 60min | loading | linear | 17.0 | 17.0 | 18.0 | 25.0 | 99.4% | 0 | 5 | 0 |
| safari 26 | 60min | pan | linear | 17.0 | 17.0 | 19.0 | 37.0 | 98.5% | 0 | 5 | 0 |
| safari 26 | 60min | pan | log | 17.0 | 17.0 | 19.0 | 36.0 | 98.1% | 0 | 5 | 0 |
| safari 26 | 60min | playback | linear | 17.0 | 17.0 | 19.0 | 40.0 | 97.6% | 0 | 5 | 0 |
| safari 26 | 60min | zoom | linear | 17.0 | 17.0 | 18.0 | 40.0 | 99.0% | 0 | 5 | 0 |
| safari 26 | 60min | zoom | log | 17.0 | 17.0 | 19.0 | 39.0 | 98.7% | 0 | 5 | 0 |

## speed

| Browser | File | Build | Decode, ms per minute | STFT, ms per minute | First columns, ms | Whole file, s | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chrome 159 | 1min | scalar | 104.0 (102.1 to 105.6) | 57.0 (55.6 to 58.7) | 153 (150 to 157) | 0.18 (0.18 to 0.18) | 10 | 0 |
| chrome 159 | 1min | simd | 57.1 (56.2 to 57.8) | 45.0 (44.3 to 45.4) | 102 (101 to 103) | 0.12 (0.12 to 0.12) | 10 | 0 |
| firefox 162 | 1min | scalar | 117.5 (117.0 to 119.5) | 84.0 (84.0 to 84.0) | 216 (213 to 217) | 0.23 (0.23 to 0.24) | 10 | 0 |
| firefox 162 | 1min | simd | 73.0 (72.3 to 73.8) | 48.5 (48.0 to 49.8) | 141 (136 to 148) | 0.15 (0.15 to 0.16) | 10 | 0 |
| safari 26 | 1min | scalar | 122.0 (121.3 to 122.8) | 49.0 (49.0 to 49.0) |  | 0.20 (0.20 to 0.20) | 10 | 0 |
| safari 26 | 1min | simd | 84.0 (83.2 to 84.0) | 34.0 (34.0 to 34.8) |  | 0.15 (0.15 to 0.15) | 10 | 0 |
| chrome 159 | 10min | scalar | 53.1 (52.9 to 53.3) | 44.4 (44.2 to 44.5) | 154 (151 to 155) | 1.03 (1.03 to 1.03) | 10 | 0 |
| chrome 159 | 10min | simd | 35.2 (35.2 to 35.3) | 31.7 (31.6 to 31.8) | 101 (98 to 104) | 0.73 (0.73 to 0.73) | 10 | 0 |
| firefox 162 | 10min | scalar | 61.8 (61.5 to 62.0) | 46.0 (45.9 to 46.2) | 216 (211 to 220) | 1.16 (1.15 to 1.16) | 10 | 0 |
| firefox 162 | 10min | simd | 40.3 (39.9 to 40.5) | 33.5 (33.3 to 33.7) | 144 (139 to 148) | 0.81 (0.81 to 0.83) | 10 | 0 |
| safari 26 | 10min | scalar | 64.8 (64.6 to 65.0) | 42.4 (42.3 to 42.6) | 216 (214 to 217) | 1.16 (1.15 to 1.16) | 10 | 0 |
| safari 26 | 10min | simd | 40.5 (40.4 to 40.7) | 29.5 (29.4 to 29.5) | 164 (163 to 166) | 0.79 (0.78 to 0.79) | 10 | 0 |
| chrome 159 | 60min | scalar | 48.5 (48.0 to 48.6) | 43.1 (42.9 to 43.2) | 156 (153 to 160) | 5.77 (5.72 to 5.78) | 10 | 0 |
| chrome 159 | 60min | simd | 32.9 (32.7 to 33.0) | 30.5 (30.5 to 30.6) | 104 (101 to 107) | 4.08 (4.07 to 4.10) | 10 | 0 |
| firefox 162 | 60min | scalar | 56.6 (56.1 to 56.7) | 42.6 (42.4 to 42.6) | 211 (210 to 219) | 6.29 (6.25 to 6.30) | 10 | 0 |
| firefox 162 | 60min | simd | 37.2 (36.9 to 37.3) | 32.2 (32.0 to 32.2) | 147 (137 to 148) | 4.51 (4.50 to 4.52) | 10 | 0 |
| safari 26 | 60min | scalar | 59.5 (59.2 to 59.7) | 41.8 (41.6 to 41.9) | 215 (215 to 216) | 6.49 (6.46 to 6.50) | 10 | 0 |
| safari 26 | 60min | simd | 35.0 (34.9 to 35.3) | 28.9 (28.8 to 29.0) | 164 (163 to 164) | 4.29 (4.26 to 4.30) | 10 | 0 |

## variety

| Browser | File | Decode, ms per minute | STFT, ms per minute | First columns, ms | Whole file, s | Runs | Mac in use |
| --- | --- | --- | --- | --- | --- | --- | --- |
| chrome 159 | 10min | 34.7 (34.5 to 35.0) | 31.7 (31.6 to 31.7) | 104 (102 to 115) | 0.72 (0.72 to 0.73) | 10 | 0 |
| chrome 159 | 10min-vbr | 30.0 (29.9 to 30.1) | 31.9 (31.8 to 32.0) | 134 (132 to 136) | 0.67 (0.67 to 0.68) | 10 | 0 |
| chrome 159 | 10min-128k | 31.4 (31.2 to 31.5) | 31.8 (31.6 to 31.9) | 130 (128 to 132) | 0.69 (0.68 to 0.69) | 10 | 0 |
| chrome 159 | 10min-320k | 37.0 (36.7 to 37.3) | 31.5 (31.3 to 31.7) | 74 (73 to 75) | 0.75 (0.74 to 0.75) | 10 | 0 |
| chrome 159 | 10min-mono | 17.3 (17.3 to 17.4) | 32.7 (32.6 to 32.7) | 130 (129 to 132) | 0.55 (0.55 to 0.56) | 10 | 0 |
| chrome 159 | 10min-48khz | 35.7 (35.5 to 36.1) | 34.4 (34.2 to 34.5) | 109 (106 to 115) | 0.76 (0.76 to 0.77) | 10 | 0 |
