# 04-integrate: Integration and comparison

Status: completed
Owner: unassigned
Dependencies: none (04 integrates 01–03)
Parallel group: adapters
Complexity: high

## Goal and requirements

Wire all application execution paths including sessions, cancel, cache isolation and model test. Find original chapter corresponding to specified translated output; fixed region comparison for all engines, preserve originals. Build/check/UI review and package local app as appropriate; no publish.

## Contract

Engine IDs: manga_ocr, mit48px, mit48px_ctc, hayai_ocr_v2, paddleocr_vl_manga, ppv6_onnx, google_screen_ai_ocr, macos_ocr. Existing hayai/hunyuan/paddle-legacy stay intact. New engines share extra-regions provider and existing region detector. Python CLI extra-ocr.py --engine ID --image PATH --regions PATH --output PATH --device cpu|gpu --source-language ja --cache-dir PATH. Input: Hayai region manifest. Output: Hayai-compatible items/effectRegions with geometry locked, engine identity diagnostics. Root owns CLI, TS orchestration, environment provisioning and final integration. Python adapters export load_recognizer(engine, device, cache_dir) returning callable PIL RGB image -> str; lazy imports, no package/model install at import time. Engine loading errors propagate; never substitute another engine.

## Ownership

root-owned runtime orchestration, CLI, provisioning, report scripts
Preserve all preexisting dirty files; do not edit unrelated user changes. Read AGENTS.md. No release, commit, or source/library deletion.

## Acceptance / tests

Real inference where possible; error states explicit. Run focused tests. Report exact changed files, commands/results, limitations and dependency versions. No fake success or silently different models.

## Handoff

Return changed files, checks, model/runtime paths, decisions, risks and integration instructions.

Installation completed after user confirmed app exit; see MANAGEMENT.md and installed-app.json for signature/data/runtime verification.
