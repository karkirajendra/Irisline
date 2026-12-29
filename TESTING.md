# Verification

## Reproduce on Ubuntu

Use Node 24 and the Python environment described in README.md. Install Chromium for Playwright or set CHROME to a compatible local executable.

```sh
npm ci
npm test
npm run build
npx playwright install chromium
.venv/bin/python tests/fixture.py
node tests/distance.mjs
node tests/travel.mjs
node tests/pointers.mjs
PYTHON="$PWD/.venv/bin/python" npm run smoke
WEBM=1 PYTHON="$PWD/.venv/bin/python" npm run smoke
node tests/benchmark.mjs
```

The fixture script downloads the [MediaPipe test portrait](https://storage.googleapis.com/mediapipe-assets/portrait.jpg), checks its digest and creates a silent 12 FPS WebM plus a 24 FPS Y4M camera input in /tmp. The test clip is a sequence of still images with transitions to blank, low exposure and two copies of the portrait. It contains no embedded tracking coordinates. The browser test feeds those images through the real model pipeline, checks decoded MP4 or WebM timestamps, verifies downloaded dimensions and optionally runs an independent OpenCV check of the red pixels. Chromium uses a file-backed camera for this test. It is not a physical camera test.

To repeat against the optional laptop, run the HTTPS server and set URL to its HTTPS origin and TEST_TOKEN to its current pairing code in the smoke test environment. Use an isolated test server only. The Playwright test context allows test certificates in this mode. The app itself has no certificate bypass.

The travel fixture moves the same fixed portrait across a 1280 × 720 frame, reverses direction, then shows eight blank frames. The browser test uses a mirrored file-backed camera. It checks travel in both directions, a steady head during translation, cleared indicators on loss, reacquisition, and portrait and landscape layouts. This isolates translation from the real eye and head movement sample below.

## Session reports

The report tests use synthetic timestamps to check saccade and blink counts, tracking breaks, face-selection boundaries, CSV fields and heatmap cells. The screen tests include out-of-range estimates and edge coordinates. They verify the aggregation rules independently of calibration accuracy.

The Chromium smoke test opens the clip by drag-and-drop in local MP4 mode and through the file input in WebM or laptop mode. It cancels one analysis, then scans again and verifies 48 CSV rows with the original timestamps. It checks empty gaze fields on dark and blank frames, the selection cue at 3.5 s, chart switching, navigation to the first gap, keyboard stepping, seeking back to the video, clearing the report and a short camera analysis.

For a physical screen check, complete front-camera calibration, start analysis and look at several well-separated points. Finish without resizing the viewport. Check the heatmap and compare its count with CSV rows where both screen coordinates are present and between zero and one. Try a second run with the camera moved out of the calibration pose. Suspended predictions should have empty screen coordinates.

## Motion regression

Download the [OpenFace webcam sample](https://github.com/TadasBaltrusaitis/OpenFace/blob/master/samples/2015-10-15-15-14.avi) separately for this optional check. The ZIP excludes the sample and its frames.

```sh
curl -fL https://raw.githubusercontent.com/TadasBaltrusaitis/OpenFace/master/samples/2015-10-15-15-14.avi -o /tmp/iris-turn.avi
.venv/bin/python tests/motion.py /tmp/iris-turn.avi /tmp/iris-glances
node --experimental-strip-types tests/motion.mjs /tmp/iris-glances
```

The extractor checks the file digest and takes every third frame from the 30 FPS video. The browser test runs the production worker in Chromium with 100 ms between input timestamps, then passes its results to the TypeScript tracker. This tests movement at a 10 FPS sampling interval. It does not measure real-time throughput.

On this clip the previous tracker returned a direction on 259 of 281 inputs. The new movement checks recovered 11 rejected changes when replaying the same measurements. Independent per-frame landmark detection brought coverage to 279 of 281. Frames 132 and 135 had nearly closed eyes and were suppressed. The test checks the horizontal sign of seven glances, including a downward side glance at frame 291, and tracking through turns to either side. The Motion checks also compare iris and head direction separately on four sampled frames. One-eye fallback at larger angles was tested with numerical inputs. These counts measure availability on one recording. They do not establish gaze accuracy or performance on a phone.

## Pointer stability

The pointer browser test changes tip styles, size and response on the same paused portrait. It compares rendered red pixels, then checks mirrored 9:16 Fit output. Unit tests cover screen convergence with known input coordinates.

On the recorded motion sample, 176 consecutive pairs had two usable readings, no confirmed fast movement on either frame, less than 0.02 horizontal and 0.015 vertical change in normalized iris displacement, and a current raw projection magnitude above 0.1. Median absolute change in projected direction between these frames was 1.38° before the pointer update, 1.11° with Balanced and 0.94° with Steady. All 30 corroborated steps over 0.18 in projected displacement reached the current raw direction on that sample in Balanced. This measures the filter response on one recording. It includes natural movement and provides no ground truth for screen accuracy.

## Results obtained during this build

- TypeScript checking, production build and 62 unit tests passed. Pointer tests check diagonal response, holding still, fast steps, weak directions, letterboxing, convergence, outliers and repeated calibration dots. Movement tests cover a distractor entering the previous location, a missing frame, ambiguous selection, mirroring, suppression of false head turns and separation of the three movement indicators. The distance tests cover crop mapping and coverage, off-axis projection, tilt, camera constraint handling with a test double, minimum eye resolution and iris shape. Tests cover eight directions of eye-only displacement, a rotated head with compensating displacement, Intel depth sign, blinks, weak eye contrast, corrupted iris, face loss/recovery, scene intersection, outlier handling, calibration math, mirroring, 9:16 rendering and inverse tap mapping, subject selection and replay, stable neutral sampling and degenerate calibration rejection. These tests exercise known numerical inputs.
- The distance test uses an additional 1920 × 1080 WebM from the fixture script. It places a 290 × 290 resized portrait at the center and off to the upper right, then reduces it to 160 × 160 and ends with a blank frame. Auto detected the centered face with the native crop search and cleared its overlay on blank frames. Distance detected eyes at both positions with the narrower eye measuring 18 and 19 pixels respectively. At 10 pixels the app requested a closer view and suppressed the rays. The blank frame had no rays. The matching 1080p Y4M camera test detected the off-center portrait in a mirrored preview, exercised a tap and verified that both magnified iris outlines appeared. This measures detection on a resized portrait. It does not establish a distance in meters or validate gaze direction.
- Headless Chromium, AMD Ryzen 7 5700U, CPU delegate, 540×540 repeated portrait, one worker, five warm-up and 60 measured inferences per configuration. No physical camera, no screen accuracy measurements. Throughput includes image bitmap transfer and result delivery. Inference latency is measured inside the worker.

| Configuration | Worker FPS | Median inference | 95th percentile |
| --- | ---: | ---: | ---: |
| Face and ONNX | 31.9 | 29.1 ms | 31.0 ms |
| Lite geometry | 38.0 | 24.1 ms | 25.9 ms |
| Face and ONNX, scene every 8th frame | 13.7 | 46.5 ms | 249.8 ms |

- Face detection succeeded on all 60 repeated portrait inputs per configuration. All eight scene calls on the benchmark portrait yielded object and pose results. The optional backend returned a person, tie, pose, iris landmarks and gaze vector. These are functional checks with one portrait.
- Browser checks passed for file loading, debug display, stepping forward and backward, PNG capture, play/pause, full export, selecting a face in a mirrored 9:16 fit preview, setting and clearing neutral on the file-backed camera, entering and cancelling calibration, camera recording with pause/resume, and 9:16 download. Local and paired WSS tests both produced 48-frame MP4s with every presentation timestamp within 3 ms of its 12 FPS source schedule. Selecting the left face in the mirrored preview at 3.5 s chose the right face in the unmirrored output from frame 43 onward. The line was absent on all eight blank and six dark frames, present on the 14 initial and 12 recovered single-face frames. With the file-backed 24 FPS portrait camera the Lite display showed 24 FPS and produced 270×480 MP4. With the optional Multiple faces setting on, the file-backed camera displayed 14 FPS in a separate local WebM run. These display readings are snapshots, not sustained benchmarks. Speed varies with system load.
- Repeating the browser test with WEBM=1 hid AVC and MP4 support from the feature checks. Chromium encoded a real 48-frame WebM with the same timestamp and red-pixel checks and a 270×480 WebM camera recording. This exercises the fallback on desktop Chromium.
- The live performance display counts completed frames over a moving interval. Its milliseconds are individual detector processing time, excluding capture, network and rendering. During offline export FPS is processing throughput.
- The reference TikTok URL could not be accessed. The overlay follows the written description. A physical webcam, Android handset, Galaxy M32, live fixation targets, eyeglasses, glare, real blinks, hardware switching, actual multi-person interactions, GPU acceleration, native WebM-only hardware and long recordings were not independently verified. No human screen-error or angular accuracy figure is available.

## Field checklist

| Check | Procedure and expected observation |
| --- | --- |
| Axes and fixation | In Eyes mode, hold the head steady and look left, right, up, down and diagonally. Check iris alignment and direction in the mirrored preview and saved file. Compare Lite and Auto. |
| Calibration | Fit both profiles, record the four-point validation mean, then use new targets with known CSS coordinates. Keep the held-out results separate. Rotate and reposition the phone, verify profile suspension and repeat. |
| Head and eyelids | Maintain fixation while turning slowly, blink, wink and briefly cover an eye. Check for drift or rays drawn over occlusion. Repeat with clear glasses, glare and reduced light. |
| Loss and other people | Leave and return. Enable Scene, bring in a second person, hands, phone and laptop. Verify the primary face and check that a label change does not bend a ray. |
| Distance and focus | Try a rear camera at eye height. Measure the actual subject distance and log the displayed resolution and eye widths at each position. Try a tap near the edge, check alignment with the close-ups and record any drift or false detections. Test manual focus, continuous autofocus and zoom when available. Confirm rays clear after loss. |
| Mobile | In Android Chrome grant permission, swap front/rear repeatedly, test portrait, landscape and fullscreen. Record sustained FPS, latency, throttling and heat for each configuration. Check the laptop mode over trusted Wi-Fi separately. |
| Export | Compare timestamps across scene cuts and blinks for an actual moving subject. Check original and portrait framing, recording pause/resume, variable-rate files and supported MP4/WebM codecs. Verify that controls are absent. |
