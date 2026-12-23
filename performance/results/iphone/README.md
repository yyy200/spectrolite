# Full results on the iPhones

Made by `node performance/run/summary.mjs --iphone`. Figures are medians, with the range of the middle half of the runs in brackets. The [performance README](../../README.md) explains the results, the test conditions and the method.

## js

| Phone | Browser | File | Build | Decode, ms per minute | STFT, ms per minute | First columns, ms | Whole file, s | Runs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| iPhone 15 Pro | safari 27 | 10min | js | 50.7 (50.6 to 50.9) | 60.3 (60.2 to 60.9) | 312 (308 to 335) | 1.34 (1.33 to 1.35) | 5 |
| iPhone 15 Pro | safari 27 | 10min | scalar | 82.9 (82.6 to 83.1) | 57.4 (57.4 to 57.8) | 302 (259 to 332) | 1.60 (1.55 to 1.62) | 5 |
| iPhone 15 Pro | safari 27 | 10min | simd | 49.8 (49.6 to 49.8) | 39.2 (39.2 to 39.2) | 290 (280 to 294) | 1.10 (1.09 to 1.13) | 5 |
| iPhone 15 Pro | safari 27 | 60min | js | 46.4 (46.1 to 46.4) | 60.8 (60.1 to 61.3) | 311 (286 to 321) | 7.06 (7.04 to 7.12) | 5 |
| iPhone 15 Pro | safari 27 | 60min | scalar | 80.5 (79.0 to 80.6) | 57.3 (57.1 to 57.6) | 269 (243 to 352) | 8.86 (8.73 to 8.95) | 5 |
| iPhone 15 Pro | safari 27 | 60min | simd | 45.7 (45.4 to 46.0) | 38.6 (38.5 to 38.6) | 220 (214 to 253) | 5.64 (5.58 to 5.71) | 5 |
| iPhone 17 Pro Max | safari 27 | 10min | js | 44.1 (43.6 to 44.1) | 51.6 (51.2 to 51.7) | 259 (251 to 278) | 1.12 (1.11 to 1.13) | 5 |
| iPhone 17 Pro Max | safari 27 | 10min | scalar | 73.2 (73.1 to 73.6) | 48.6 (47.1 to 48.9) | 253 (245 to 254) | 1.36 (1.35 to 1.36) | 5 |
| iPhone 17 Pro Max | safari 27 | 10min | simd | 42.6 (42.4 to 42.8) | 33.4 (33.3 to 33.9) | 230 (223 to 240) | 0.91 (0.91 to 0.92) | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | js | 41.8 (41.7 to 42.7) | 52.1 (51.8 to 52.6) | 221 (219 to 267) | 6.24 (6.15 to 6.25) | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | scalar | 71.3 (71.1 to 71.7) | 49.9 (49.8 to 50.0) | 231 (230 to 233) | 7.78 (7.77 to 7.79) | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | simd | 40.3 (39.9 to 40.5) | 34.3 (33.9 to 34.3) | 224 (201 to 271) | 5.15 (5.10 to 5.18) | 5 |

## length

| Phone | Browser | File | Build | Loaded | Failed attempts | Reason | Runs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| iPhone 15 Pro | safari 27 | 120min | simd | yes | 0 |  | 1 |
| iPhone 15 Pro | safari 27 | 180min | simd | yes | 0 |  | 1 |
| iPhone 15 Pro | safari 27 | 240min | simd | yes | 0 |  | 1 |
| iPhone 15 Pro | safari 27 | 360min | simd | no | 2 | the page crashed or was reloaded | 2 |
| iPhone 17 Pro Max | safari 27 | 120min | simd | yes | 0 |  | 1 |
| iPhone 17 Pro Max | safari 27 | 180min | simd | yes | 0 |  | 1 |
| iPhone 17 Pro Max | safari 27 | 240min | simd | no | 2 | the page crashed or was reloaded | 2 |

## smoothness

| Phone | Browser | File | Build | Motion | Scale | Idle frame, ms | Median frame, ms | 99th percentile, ms | Longest, ms | On time at 60 fps | Over 50 ms | Runs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| iPhone 15 Pro | safari 27 | 60min | simd | loading | linear | 17.0 | 17.0 | 17.0 | 21.0 | 99.8% | 0 | 5 |
| iPhone 15 Pro | safari 27 | 60min | simd | pan | linear | 17.0 | 17.0 | 17.0 | 22.0 | 99.9% | 0 | 5 |
| iPhone 15 Pro | safari 27 | 60min | simd | pan | log | 17.0 | 17.0 | 17.0 | 24.0 | 99.8% | 0 | 5 |
| iPhone 15 Pro | safari 27 | 60min | simd | playback | linear | 17.0 | 17.0 | 17.0 | 76.0 | 99.7% | 1 | 5 |
| iPhone 15 Pro | safari 27 | 60min | simd | zoom | linear | 17.0 | 17.0 | 17.0 | 23.0 | 99.8% | 0 | 5 |
| iPhone 15 Pro | safari 27 | 60min | simd | zoom | log | 17.0 | 17.0 | 17.0 | 22.0 | 99.9% | 0 | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | simd | loading | linear | 17.0 | 17.0 | 21.9 | 40.0 | 97.7% | 0 | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | simd | pan | linear | 17.0 | 17.0 | 17.0 | 19.0 | 100.0% | 0 | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | simd | pan | log | 17.0 | 17.0 | 17.0 | 38.0 | 99.7% | 0 | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | simd | playback | linear | 17.0 | 17.0 | 18.0 | 30.0 | 99.6% | 0 | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | simd | zoom | linear | 17.0 | 17.0 | 17.0 | 20.0 | 100.0% | 0 | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | simd | zoom | log | 17.0 | 17.0 | 17.0 | 23.0 | 99.9% | 0 | 5 |

## speed

| Phone | Browser | File | Build | Decode, ms per minute | STFT, ms per minute | First columns, ms | Whole file, s | Runs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| iPhone 15 Pro | safari 27 | 10min | scalar | 83.6 (82.3 to 84.8) | 57.4 (57.3 to 57.6) | 271 (270 to 278) | 1.57 (1.56 to 1.61) | 5 |
| iPhone 15 Pro | safari 27 | 10min | simd | 50.4 (48.9 to 51.3) | 39.3 (39.2 to 39.4) | 262 (220 to 269) | 1.09 (1.03 to 1.19) | 5 |
| iPhone 15 Pro | safari 27 | 60min | scalar | 83.1 (82.3 to 83.7) | 59.2 (58.5 to 59.5) | 272 (258 to 279) | 9.17 (9.07 to 9.20) | 5 |
| iPhone 15 Pro | safari 27 | 60min | simd | 46.6 (46.4 to 47.0) | 38.9 (38.6 to 39.1) | 202 (196 to 220) | 5.72 (5.69 to 5.73) | 5 |
| iPhone 17 Pro Max | safari 27 | 10min | scalar | 72.6 (72.1 to 73.7) | 47.4 (46.8 to 48.1) | 242 (239 to 255) | 1.37 (1.34 to 1.40) | 5 |
| iPhone 17 Pro Max | safari 27 | 10min | simd | 42.7 (42.4 to 42.8) | 33.4 (32.6 to 33.7) | 214 (201 to 219) | 0.93 (0.92 to 0.94) | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | scalar | 70.8 (70.5 to 72.4) | 49.1 (48.9 to 50.5) | 235 (229 to 252) | 7.71 (7.65 to 7.91) | 5 |
| iPhone 17 Pro Max | safari 27 | 60min | simd | 40.4 (39.6 to 40.5) | 34.0 (33.0 to 34.4) | 201 (193 to 246) | 5.13 (5.13 to 5.14) | 5 |
