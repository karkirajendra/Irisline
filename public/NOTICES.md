Irisline third-party components
==============================

- Google MediaPipe Tasks Vision, bundled WebAssembly files, face bundle and the tessellation edges extracted from FaceLandmarker are retained from the supplied Irisline package. See LICENSE.txt for Apache 2.0.
- Google MediaPipe EfficientDet Lite0 int8 and Pose Landmarker Lite float16 are unmodified task assets. See the distribution links and model cards in MODELS.md in the source package.
- Intel Open Model Zoo gaze-estimation-adas-0002 FP32, Copyright Intel Corporation, Apache 2.0. Irisline converted the IR graph to ONNX, replacing its final singleton slices with a flatten. The learned parameters are unchanged. See LICENSE.txt and scripts/convert.py in the source package.
- ONNX Runtime Web, React, React DOM, Scheduler, Lucide and Mediabunny notices are in licenses/. Unmodified Mediabunny 1.25.0 source is available from https://www.npmjs.com/package/mediabunny/v/1.25.0 and https://github.com/Vanilagy/mediabunny . The dependency lockfile records the exact package tarball and integrity.
