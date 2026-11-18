# 02 Capture and comparison
Status completed. Owner comparison agent. Complexity high. Group A. Dependencies none for capture; 01 for corrected report.
Own scripts/title-region-* and .tmp/title-region-regrouping artifacts, no production src writes. Read previous .tmp/ocr-comparison-20261118 inputs and scripts. Capture real production detection raw ComicPageDetectionResult for 16 copied original images into .tmp/title-region-regrouping/detections/001.json etc and baseline manifests BEFORE geometry changes; coordinate evidence promptly. Use local bundled Electron/runtime and detector API, never library modifications. Do not run expensive OCR until root authorizes final geometry.
Prepare reproducible benchmark inputs using corrected manifests (old saved geometry vs fresh detection clearly separated), all11 engines and report machinery. Source/settings immutable hashes. Final delivery new directory under user chapter path. Report commands, evidence paths, differences, limitations. Root handles old-engine runs if required; coordinate exclusive inference resources.

## Evidence and reproducibility (2026-11-18)
- Capture complete: 16 pages, 49 dialogue regions, 27 effect regions, production `detectPageTextRegions` with WASM detector and installed verified model. Lossless full float32 mask logits are gzip/base64, not rounded or threshold-only. Frozen baseline compiled geometry and raw captures are under `.tmp/title-region-regrouping`.
- Final replay source: `src/main/textDetection/hayaiRegionGeometry.ts`, frozen transpilation `candidate-geometry.cjs`. Raw001 regression produced chapter label and full title. All other 15 page region arrays are exactly equal; all 27 effect regions exactly equal. Previous saved49 block boxes match baseline to <=0.001px (serialization tolerance only).
- `capture-provenance.json` binds raw captures, final geometry source, and corrected manifests by SHA-256. `source-before.json` records library/settings hashes. `geometry-audit.json` and `geometry-comparison.html` expose all16 paired overlays.
- Pure geometry timing16pages: warmed medians old293.78ms/new372.07ms. Application build was concurrent; this is diagnostic only, not a speed benchmark.
- Inputs ready in `.tmp/title-region-regrouping/comparison`:16pages/49regions, immutable copied originals, freshproduction manifests, perengine batchJSON and crops. Actual OCR awaits root build/package resource release.

Commands (from repository root):
```sh
# Capture was performed once using the frozen old compiled geometry; do not overwrite evidence.
node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .tmp/title-region-regrouping/capture.cjs
# Replay final compiled candidate against losslessly restored raw masks.
node .tmp/title-region-regrouping/replay.cjs
node .tmp/title-region-regrouping/geometry-timing.cjs
/Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python scripts/title-region-audit.py
# prepare refuses an existing benchmark snapshot; reruns should use a new --output.
/Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python scripts/title-region-comparison.py prepare
/Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python scripts/title-region-comparison.py verify
/Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python scripts/title-region-comparison.py run
/Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python scripts/title-region-comparison.py report
```
Root owns old Hayai/Paddle/Hunyuan sequential runs against this same input directory. No concurrent expensive model processes during timed OCR. Report includes engine11 firstpage old/new OCR table and explicitly says crop grouping changed; no accuracy ranking. New scripts Python compile check passed. Native capture harness lives only in `.tmp`; production code untouched by02.

Root accepted all11completed engine runs,539verified outputs,16page parity and430file delivery. Source/settings unchanged; original report preserved.
