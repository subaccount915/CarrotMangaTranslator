# 02-models: ML OCR adapters

Status: review
Owner: /root/models
Dependencies: none (04 integrates 01–03)
Parallel group: adapters
Complexity: high

## Goal and requirements

Implement manga_ocr, mit48px, mit48px_ctc, hayai_ocr_v2, paddleocr_vl_manga, ppv6_onnx. Inspect primary upstream; pin assets, preserve attribution/license. Download models on exssd. Provide dependency requirements and smoke test on local source crop.

## Contract

Engine IDs: manga_ocr, mit48px, mit48px_ctc, hayai_ocr_v2, paddleocr_vl_manga, ppv6_onnx, google_screen_ai_ocr, macos_ocr. Existing hayai/hunyuan/paddle-legacy stay intact. New engines share extra-regions provider and existing region detector. Python CLI extra-ocr.py --engine ID --image PATH --regions PATH --output PATH --device cpu|gpu --source-language ja --cache-dir PATH. Input: Hayai region manifest. Output: Hayai-compatible items/effectRegions with geometry locked, engine identity diagnostics. Root owns CLI, TS orchestration, environment provisioning and final integration. Python adapters export load_recognizer(engine, device, cache_dir) returning callable PIL RGB image -> str; lazy imports, no package/model install at import time. Engine loading errors propagate; never substitute another engine.

## Ownership

src/main/runtime/extra_ocr_models.py and extra_ocr_vendor/**; python tests
Preserve all preexisting dirty files; do not edit unrelated user changes. Read AGENTS.md. No release, commit, or source/library deletion.

## Acceptance / tests

Real inference where possible; error states explicit. Run focused tests. Report exact changed files, commands/results, limitations and dependency versions. No fake success or silently different models.

## Handoff

Return changed files, checks, model/runtime paths, decisions, risks and integration instructions.

## Verification handoff

Implemented all six adapters with pinned repository revisions. Real CPU smoke succeeded for all six on OCR-check/01-title-right.png. Evidence: .tmp/ocr-comparison-20261118/smoke-manga_ocr.json and models-smoke.log. Installed fugashi 1.5.2 / unidic-lite 1.0.8 in extra-ocr-venv; all other dependencies root-provisioned. Python 3.12, torch2.15, transformers5.23, onnxruntime1.32.

Boundary tests: python3 -m unittest discover -s tests/python -p test_extra_ocr_models.py (3 passed). py_compile passed. Devices tested: CPU only. Single crop is smoke evidence, not accuracy ranking. Full chapter and app integration remain root-owned.

Model weights/cache are /Volumes/exssd/AI/carrot-translation/extra-ocr-models. MIT/PPv6 expect line crops; callable identity exposes lineOnly and actualDevice. Vendored code has GPL/Apache licenses and NOTICE. All downloads pinned; MIT archive/checkpoint and PPv6 ONNX checked with upstream SHA-256. No original or user output modified.
