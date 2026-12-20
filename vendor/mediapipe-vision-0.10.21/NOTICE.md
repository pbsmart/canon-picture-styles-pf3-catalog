# MediaPipe runtime and model notices

These files are redistributed under the Apache License, Version 2.0. See
[LICENSE](LICENSE). MediaPipe software and models are from Google and their
respective upstream contributors. This project does not rename the model
or claim endorsement.

## Runtime

`@mediapipe/tasks-vision` **0.10.21** was obtained from the
[official npm registry](https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz).
The exact tarball integrity is
`sha512-TuhKH+credq4zLksGbYrnvJ1aLIWMc5r0UHwzxzql4BHECJwIAoBR61ZrqwGOW6ZmSBIzU1t4VtKj8hbxFaKeA==`.
The Apache license copy is from
[MediaPipe v0.10.21](https://github.com/google-ai-edge/mediapipe/blob/v0.10.21/LICENSE).
The upstream ESM runtime (served as vision_bundle.js) and both JavaScript WASM loaders are byte-for-byte unmodified. The two
WASM binaries are losslessly gzip-compressed for static hosting; their
decompressed SHA-256 values are:

- SIMD: `f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7`
- No SIMD: `3821ea9b1f7fb8c549ef2a064ef5c85750bf375c545a49fd6eea0df44a95f1f4`

## Models

Official artifacts are unchanged and pinned to Google model version /1/:

- [Face Landmarker FP16](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task),
  SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`.
  [Upstream model cards, Apache licensing and citations](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker).
- [Selfie Segmenter Square FP16](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite),
  SHA-256 `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b`.
  [Upstream model card, Apache licensing and citations](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square).

These models are used only for on-device landmark geometry and person
segmentation. They are not face recognition, identification or
tracking. Sky selection and the generic subject fallback are simple
local color-region heuristics, not neural scene/object segmentation.
The app requests model files only when a vision feature is activated;
the current photo is not sent to another service.
