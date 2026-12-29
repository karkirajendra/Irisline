# Irisline

Irisline draws red rays from detected iris centers. It estimates direction from the eyes and head. A front-camera calibration can turn those measurements into a predicted position on the current screen. Optional scene labels describe possible 2D intersections. A person can look past an object on the same line.

## Start on Ubuntu

Unzip the release, change into the extracted Irisline directory and serve the included production build. No model download, Node installation or cloud account is needed to use this build.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [localhost](http://localhost:8000) in Chrome. Use **Start camera** or **Open video**. Opening the HTML directly from the filesystem will prevent workers and models from loading. If this port is busy, change it in the command and URL. The ZIP includes both the editable source and the compiled site. Serve only `dist/` in production.

## Review a session

Choose a preview overlay on the home screen. Open a camera or video, then select **Analyze** in the top bar. With local processing you can also drop a single video onto the home screen.

- **Camera** — Choose **Start analysis**, then **Finish** to open the report. For a screen heatmap, calibrate the front camera first and keep the same position. Analysis ends automatically at 100,000 samples or when the viewport size changes. Camera analysis only includes frames that inference processed.
- **Video** — Choose **Analyze full video** to decode the clip from the beginning with the saved face selections. This requires browser decoding support and accepts up to 100,000 indexed frames. The pass runs independently of playback speed and requires no video encoder. Cancelling discards the partial results. The player returns to its previous position.
- **Report** — Switch between **Gaze** and **Head** to compare angles at the same instant. Drag the slider or use its arrow keys to examine a sample. The arrow buttons jump to events, tracking gaps, recoveries and face changes. On video, **View frame** seeks the player to the sample. Reopen **Report** to continue. **Tracked** is the fraction of samples with a gaze estimate. **Longest run** measures continuous tracking and breaks at a missing estimate, a detected subject change, a selection cue or a gap over 250 ms.
- **Screen heatmap** — Brighter cells contain more on-screen estimates. The map uses calibrated viewport coordinates only. Off-screen predictions, suspended calibration and missing estimates contribute nothing. The grid shows sample counts, which can vary with frame rate.
- **Save CSV** — Export your measurements before stopping, switching sources or leaving a live camera tab. The app keeps a single report in memory. **Clear report** removes it and lets you start another. It contains no images or face landmarks. Treat downloaded measurements as private.

### Reading the CSV

| Columns | Interpretation |
| --- | --- |
| `time_ms` | Video presentation time or camera time since the first sample, in milliseconds |
| `tracked`, `quality` | 1 for a usable direction, 0 otherwise. Quality is a signal score from 0 to 1 when available. It does not measure gaze accuracy. |
| `gaze_x_deg`, `gaze_y_deg` | Estimated horizontal and vertical gaze angles in the source image before mirroring or neutral adjustment. Positive means right or down. Missing estimates are blank. |
| `head_yaw_deg`, `head_pitch_deg` | Estimated head rotation in degrees in source coordinates |
| `phase`, `events` | Current movement or tracking status and newly detected events separated by a vertical bar. Blinks are confirmed on reopening. A sustained saccade counts once. |
| `screen_x`, `screen_y` | Calibrated viewport fractions from the top left. Values outside 0–1 are preserved in the CSV. |
| `subject_change` | 1 for a face selection cue or a detected switch. Totals span all selected subjects, and a switch can go undetected. |

## Use the camera

1. Allow camera access and face a soft light. Move close enough to resolve both irises. Try **Eyes** in the display selector. The rings should stay on the irises.
2. **Front** mirrors the preview and saved pixels together by default. Use **Mirror** in settings to override this on any source. **Flip camera** closes the current stream and opens the other camera. **Rear** and uploaded clips always use observer coordinates. They never load screen calibration. **Stop** closes the source. Leaving the tab stops a live camera.
3. The sliders button opens settings. Lines, Eyes, Motion, Mesh, Angles and Debug are available during tracking. Change the pointer tips, response, color, stroke width, glow and aspect there. Choose performance, acceleration, scene and laptop options before opening the source. The expand button uses the browser fullscreen API if available.
4. With **Scene targets** enabled, Debug shows boxes around people, other faces, visible upper bodies, approximate hands and detected objects such as phones and laptops. The app follows one primary face and can detect up to three in this mode. The label is a separate inference and cannot move the lines. A weak or missing intersection can be unknown or outside the frame.
5. Use **Lines** for a clean recording. The red shutter starts and stops recording. Pause and resume with the adjacent button on camera, or playback controls for a clip. The small camera button downloads a PNG. Download the latest recording before creating another or reloading.

### Pointer controls

Open **Tracking settings** or **Display mode** while using the camera. The defaults are **Arrows** and **Balanced**.

- **Pointer tips** offers arrows, rings and plain lines. With no screen calibration, markers point along the measured rays near the picture edge. They do not identify a real-world object. **Tip size** ranges from 70% to 200%. Tips may merge or disappear if they overlap or the ray is very short.
- **Pointer response** changes how much small movements are smoothed. Use **Steady** if the lines shake during a hold, **Quick** for faster response to small glances or **Balanced** for general use. The line origins follow the current irises in every mode.
- For one estimated screen point, use the front camera, keep the phone steady and complete **Calibrate → 9 points**. When the fit applies, both lines converge and a single ring marks the predicted point. **Lines only** hides the marker. A point in a screen margin outside the picture appears only in the preview. An off-screen estimate is never snapped to the edge.
- Aim near the lens and the projection can become too short for a stable direction. Directional lines pause until the signal is clearer. A blink, missing face or unreliable measurement clears the pointer.

### Moving eyes, head turns and side views

Motion tracking is automatic. Start with **Auto** at normal range. Try **Lite** if the displayed frame rate is low, or **Distance** for small faces. Leave **Scene targets** off while checking rapid movement. Use **Eyes** to check iris positions and **Angles** to check changes in direction.

Choose **Display mode → Motion** on the camera, or **Tracking settings → Motion** on a video. Arrows show what changed recently. A dot means steady. The indicators follow the preview's mirror setting and stay out of recordings.

| Indicator | What to try |
| --- | --- |
| Eyes | Hold your head steady and look from side to side. This measures the iris moving within the eye. |
| Head turn | Turn your head left and right or nod. The indicator measures how your face turns relative to the camera. |
| In frame | Move sideways without turning. This tracks your face moving across the image. Moving the camera can have the same effect. |

Below the indicators, the event row classifies the current eye movement and shows the latest event:

- **Fixation** with its duration, **Saccade** with its size and direction, and **Pursuit** for a slow, steady sweep, such as following a moving finger.
- **Blink**, **Eyes closed** for a closure longer than half a second, and **Right wink** or **Left wink**, which name the person's own eye.
- **Nod** and **Shake** for repeated head movement.
- A blink count, a per-minute rate after 10 seconds, and a saccade count.

Webcam thresholds are much coarser than a laboratory eye tracker. Saccades smaller than about 3° and a one-eye wink in a side view are not reported. The row stays visible during a blink. **Debug** shows the same information as text.

A dash means there is too little recent data to compare. When you hold a side glance, the movement indicator will settle while the gaze lines can continue pointing to the side.

- Move your eyes left and right, then turn your head. Changes supported by the irises or head pose can update the lines on the current frame. Looking at the same point while turning your head can naturally produce little change in gaze direction.
- During a partial turn, the app may show **Side view · one eye tracked**. The line starts at the visible iris. The other line and close-up return when the second eye is usable again. One-eye direction is less reliable. Screen calibration and neutral sampling need both eyes.
- Full profiles, blinks, occlusions, very small eyes and motion blur can still interrupt tracking. Keep the eyes well lit. A straight look into the camera can have too little projected direction for a line.
- A saved screen calibration pauses when you move out of its fitted position. The direction overlay can continue. Return to the calibrated position to resume screen gaze.

### Tracking someone farther away

1. On the home screen tap **Distance mode off** to turn it on. Choose **Start camera**, then **Flip camera** to use the rear camera for another person. You can also turn on Distance before **Open video**.
2. Hold the camera at eye height and aim at the face. Light the eyes from the front. The guide turns green within about 2° of level when the browser supplies motion data. With no motion reading, use the dashed line as a visual reference.
3. Tap the person's face, even if the app is still searching. This directs the next search to that area. When available, the app also requests a focus point there in autofocus mode. The tap still directs the search on a fixed-focus camera.
4. Choose **Display mode → Eyes** to inspect both irises in the magnified preview. The outlines are estimates. The numbers are the narrower eye's corner-to-corner width and each iris's estimated diameter in detection pixels. The close-ups stay out of saved videos and screenshots.
5. The app requires at least 14 pixels across each eye used for gaze. Aim for 21 pixels or more and check that the outlines stay centered. Move closer if the eyes look blurry. Zoom may only enlarge the same pixels.
6. Open **Tracking settings → Camera** to see the actual resolution and reported focus mode. The app requests continuous autofocus where supported. Zoom, manual focus and the switch back to continuous autofocus depend on the camera and browser. Adjust the lens before setting neutral or calibrating.

Distance requests 1920 × 1080 and searches overlapping sections of the frame. As the person moves, it aims the next search in their direction of travel. This can take several frames and use more power. Leave **Multiple faces** and **Scene targets** off for a single subject. Neither the pixel counts nor the level guide establishes gaze accuracy at a particular distance.

### Select a face and set a neutral direction

- Before opening a source, enable **Multiple faces** to track up to three candidates without running the object or pose models. **Scene targets** also enables this. Tap a detected face to choose which pair of eyes supplies the rays. Taps in black padding are ignored. A tap outside a detected face can direct the search or focus without pinning a subject.
- The tracker compares face position, size and recent movement. When a selected face is missing or two matches are too similar, it hides the rays until a clearer match returns. Tap again after fast movement or a cut. Similar positions and crossing people can cause a switch. No identity recognition runs. Use **Reset face selection** to restore automatic selection and clear the source's selection history.
- For clips, pause and choose a face at the frame where tracking should switch. Later selections replay during playback and full export. Choosing again at an earlier time replaces all later selections. Seeking across a long gap can require reselecting if a face has moved far from its saved position.
- In a live camera view, open settings, press **Set neutral** and look into the lens. After a settling period the tracker uses the median of eight consecutive stable direction measurements. A blink interrupts sampling. The direction overlay now shows movement relative to that baseline. Angles still report the full 3D estimate. **Clear neutral** restores the original direction. Subject changes, sustained loss and switching cameras clear the offset.
- Neutral mode and manually selecting a face suspend any saved selfie fit without deleting it. Clear neutral or reset selection to resume. Starting a new screen calibration clears the neutral offset. Use one face for calibration.

### Screen calibration

Enter fullscreen first if desired. Open **Calibrate**, enter a profile name and choose five or nine points. Look at each dot with a steady head. If the app asks you to hold your gaze steady, keep looking at that same dot while it collects a fresh set of samples. Four additional dots are reserved for validation. The result is mean Euclidean distance in viewport CSS pixels between each held-out dot and its predicted position from median measurements. It assumes you looked at the dot. No physical eye tracker was used for ground truth. The app rejects a flat response or motion along only one axis before validation. A result above 18% of the viewport diagonal is rejected. This is a rejection threshold, not an accuracy claim.

The screen model uses regularized regression. Successful fits and a reference head position go to local storage under the profile, device, resolution, viewport, orientation and inference engine. Use the same name to switch back. **Forget current profile** clears that combination. Clear site storage to remove all profiles. A changed head position or scale suspends convergence and falls back to direction. Recalibrate after moving the camera, changing posture or rotating the phone, including when returning to a saved setup. Camera motion and head motion cannot always be distinguished.

### Video

- Open a file supported by the browser. It starts paused. Use the timeline, previous or next frame and 0.25×–2× playback. Steps use the indexed presentation timestamps and browser seeking, which can vary by codec and edit list.
- **Export** decodes from the beginning, performs inference for each frame and encodes its overlay with source timing, independent of playback speed. MP4/H.264 is preferred, then WebM/VP9 or VP8. A four-second video can take longer than four seconds to process. Keep the tab open. Cancel discards partial output.
- Without compatible WebCodecs, use the red **Record** control during playback. This records in real time at the selected speed and may skip frames under load. MediaRecorder selects a browser-supported MP4 or WebM format. Recording a camera also uses this path. A source dimension change ends the current recording to protect the file.
- The canvas is the only exported video track. UI, screen prompts and text readouts stay out of the file. Diagnostic geometry is included when selected. All exports are silent. Video dimensions keep the source aspect up to 1920 pixels on the long side with even rounding, or use a centered 9:16 crop. The crop can exclude an eye. **9:16 fit full frame** preserves the entire picture on a 720 × 1280 black canvas. The rays stop at the picture edge. Long recordings and full exports use memory for the encoded file, so begin with a short clip.

## Android and Samsung Galaxy M32

Use Chrome. Choose **Distance** for small or distant faces. For close-up use on slower phones, try **Lite** with scene and WebGL acceleration off. Lite caps inference at 576 pixels on the long side and skips the Intel network. Auto adjusts between 480 and 1280. Quality caps at 1280. Every mode follows a smaller face with a full-resolution crop, so the eyes keep their camera pixels when the frame is downscaled. Outside Lite, the app also sweeps full-resolution sections of the frame when it cannot find a face. The WebGL switch tries the MediaPipe GPU delegate and falls back to CPU. MediaPipe's JS runtime still needs browser graphics support. The paired laptop option can avoid local model execution.

**Reconnect by USB.** With the server running and one authorized Android phone connected, run `bash scripts/phone.sh` in the project directory. It checks the server, sets up forwarding and opens the site. Run it again after unplugging or switching phones. The script uses the local ADB installation or the system's Android platform tools. The release ZIP excludes ADB.

**USB for on-device processing.** Start the localhost server above. Enable USB debugging, connect the phone to a trusted laptop and authorize it. On Ubuntu with Android platform tools installed run `adb reverse tcp:8000 tcp:8000`. Open `http://localhost:8000` on the phone. This forwards the site, and the phone processes frames. Remove the mapping with `adb reverse --remove tcp:8000`. [Chrome port forwarding](https://developer.chrome.com/docs/devtools/remote-debugging/local-server) is an alternative.

**Wi-Fi and HTTPS.** Camera access requires a [secure context](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). Use a trusted certificate for the laptop hostname or LAN IP. Plain HTTP at the laptop's LAN address will generally fail. The following private-LAN example uses Ubuntu 24.04, Python 3.12 and [mkcert](https://github.com/FiloSottile/mkcert). Replace the example IP with the laptop's actual Wi-Fi IP from `hostname -I`.

```sh
sudo apt update
sudo apt install python3-venv libgl1 libglib2.0-0t64 libportaudio2 mkcert libnss3-tools
python3 -m venv .venv
.venv/bin/pip install -r server/requirements.txt
mkdir -p "$HOME/.irisline-tls"
mkcert -install
LAN_IP=192.168.1.20
mkcert -cert-file "$HOME/.irisline-tls/site.pem" -key-file "$HOME/.irisline-tls/key.pem" "$LAN_IP" localhost 127.0.0.1
.venv/bin/python server/app.py --host "$LAN_IP" --port 8443 --cert "$HOME/.irisline-tls/site.pem" --key "$HOME/.irisline-tls/key.pem"
```

Use a certificate already trusted by Android where possible. For a personal test device you control, transfer only the public `rootCA.pem` from `mkcert -CAROOT` over a trusted channel. Verify the file, install it under Android's certificate settings as a CA if permitted and remove it after testing. Trusting a local CA grants broad trust on the phone. Never share the CA private key or site private key. Keep port 8443 limited to the trusted LAN. Open `https://192.168.1.20:8443` with your own IP, verify there is no certificate warning and grant camera permission. Avoid exposing the development server to the internet.

### Optional laptop processing

The HTTPS server above also supports WSS. Local processing remains the default. In settings on the phone, enable **Laptop inference**, enter the pairing code printed in the laptop terminal, then open a camera or file. This sends downscaled JPEG frames to that same HTTPS origin. The server runs OpenCV, MediaPipe and ONNX Runtime CPU as selected and returns measurements. It checks the origin and code before accepting frames, permits two concurrent sessions and does not save images. Stop the server to invalidate the code. Do not share the code. A disconnected or idle socket can require reopening the source. Allow for Wi-Fi and JPEG overhead. The displayed inference time excludes the network.

For static HTTPS deployment, copy the contents of `dist/` to a trusted HTTPS host. Serve .mjs as JavaScript, .wasm as application/wasm and binary models without HTML fallback redirects. Keep the worker and models on the same origin. The static site supports local inference only. The optional Python service expects its own HTTPS origin and the root path /infer. Do not publish private keys, test fixtures or the source directory.

## Development

Use Node 24 with npm. Install from the pinned dependency tree. Vite copies the matching ONNX WebAssembly runtime from node_modules into public/ort. The production build is already self-contained.

```sh
npm ci
sha256sum -c models.sha256
npm test
npm run build
npm run dev -- --port 5217
```

Open [the development app](http://127.0.0.1:5217). Run `npm run preview` for a local production preview. See [testing and measured results](TESTING.md) and [model provenance and limitations](MODELS.md).

After a successful production build, run `python3 scripts/release.py --output Irisline-analysis.zip` to package the source, models and compiled site. Choose a new filename to keep an earlier ZIP.

| Location | Responsibility |
| --- | --- |
| src/main.tsx, style.css | React controls, dialogs and preview |
| src/events.ts, report.ts, Analysis.tsx, analysis.css | Movement events, session measurements, interactive review and CSV output |
| src/camera.ts, session.ts, performance.ts | Source lifecycle, frame scheduling, status, adaptive resolution |
| src/inference.ts, public/worker.js, public/engine.mjs | Worker, fallback, remote transport, model execution |
| src/eyes.ts, pose.ts, gaze.ts, motion.ts, subject.ts, smoothing.ts | Iris measurements, head pose, projection, confidence and filtering |
| src/calibration.ts, scene.ts | Profile fitting, independent checks and possible targets |
| src/framing.ts, pointers.ts, render.ts, video.ts, record.ts | Synchronized overlays, timeline indexing, offline and live encoding |
| server/ | Optional TLS and CPU inference |
| backup_v1/, legacy/ | Archived ZIP source and the newer pre-upgrade workspace source, retained for comparison only |

## Limits

A single RGB view cannot determine a true fixation in 3D. The app detects iris landmarks, not separate physical pupil centers. Unknown camera intrinsics, angle, eye anatomy, glare, eyelid occlusion, small faces, motion blur and subject changes affect results. The camera angle estimates and quality value are approximate. Near the optical axis there may be no stable direction to extend, so rays may disappear. No gaze target, attention, medical or safety conclusion should be drawn from the overlay. Use the camera and recordings with permission.
