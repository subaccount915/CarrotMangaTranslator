# Koharu HighRes 1152 local detector

Page-workflow text detection defaults to the 1152 HighRes ONNX model. The editor can select 1920, and workflow presets/defaults retain that choice. Bubble-layout and inpainting-mask paths continue to use their existing 1920 artifact.

The 1152 artifact is currently local to this Mac. Other computers cannot yet download it automatically. Do not add this model to Git or GitHub Release assets; an independently approved distribution location is required before a remote URL is configured. If the local artifact is missing or has the wrong hash, detection fails explicitly without deleting it or silently selecting a different detector.

- Original model: `mayocream/koharu-layout-highres` revision `68077eb09401a46e548190ff2786bd405113ea8b`; checkpoint SHA-256 `03de2f77281974f5084cdd8652ace2b55dc15ac0378aed66654e62537cdda255`.
- Export: RF-DETR 1.7.0, PyTorch 2.14.1, ONNX opset 17. RF-DETR's bicubic positional embedding interpolation changes the 160×160 grid to 96×96 before strict weight loading. Input `[1,3,1152,1152]`; output masks `[1,300,288,288]`.
- Local asset: `models/bubble-layout/koharu-layout-highres-1152/model.onnx` beneath each data root; 148,441,529 bytes; SHA-256 `31b8c02da0c648c5ede0e2a1ac789ac059a492a7b6d17da4bfc101746c2ff64a`.
- The 1920 model keeps its existing Hugging Face asset and automatic download contract.

An initial temporary GitHub Release experiment was withdrawn at the owner's request: the model, LICENSE and NOTICE assets were deleted and the tag remains reserved. The local model and experimental evidence remain intact.

On five sampled pages, the exported 1152 ONNX and PyTorch reference selected the same queries/classes; per-instance mask IoU was at least 0.9958. An isolated Electron WASM run processed five pages in 39.6 seconds compared with 248.0 seconds for the 1920 path. That sample is not an accuracy benchmark.

## Reproduction

```sh
python scripts/export_koharu_highres_1152.py --weights /path/to/model.safetensors --output /new/path/model.onnx
```

The exporter checks the source hash, refuses to replace an existing output, uses RF-DETR's interpolation helper, checks the ONNX graph, and rejects an output that does not match the evaluated artifact hash. Its source and output must remain outside git. The local experiment logs are stored under `/Volumes/exssd/Comic/trans/work/Blush-DC-highres-1152-test-20261202/` on this Mac.

## Importing a verified file on another computer

Until a remote model host is approved, transfer the ONNX file separately and run the following from the updated source checkout, specifying that computer's actual app data root:

```sh
node scripts/install-koharu-1152.cjs --source /path/to/model.onnx --data-root /path/to/app-data
```

The command verifies the source's exact size and SHA-256, copies to a temporary file in the destination, verifies it again, then publishes it without replacing an existing file. Running it again is safe when the installed bytes match; a conflicting existing file is preserved and reported. This manual import does not provide automatic downloading or update another computer's installed application by itself.
