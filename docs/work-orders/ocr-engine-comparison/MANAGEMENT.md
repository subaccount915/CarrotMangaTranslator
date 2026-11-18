# OCR 엔진 확장 및 챕터 비교

Objective: Add requested engines to app and compare Blush-DC-Chapter-04. No translation or source overwrite; no external publication.

Strategy: reuse immutable app regions; separate extra-regions adapters and isolated exssd Python runtime; preserve three existing pipelines.

Engine IDs: manga_ocr, mit48px, mit48px_ctc, hayai_ocr_v2, paddleocr_vl_manga, ppv6_onnx, google_screen_ai_ocr, macos_ocr. Existing hayai/hunyuan/paddle-legacy stay intact. New engines share extra-regions provider and existing region detector. Python CLI extra-ocr.py --engine ID --image PATH --regions PATH --output PATH --device cpu|gpu --source-language ja --cache-dir PATH. Input: Hayai region manifest. Output: Hayai-compatible items/effectRegions with geometry locked, engine identity diagnostics. Root owns CLI, TS orchestration, environment provisioning and final integration. Python adapters export load_recognizer(engine, device, cache_dir) returning callable PIL RGB image -> str; lazy imports, no package/model install at import time. Engine loading errors propagate; never substitute another engine.

| Work                                                             | Status      | Owner | Dependencies | Group    |
| ---------------------------------------------------------------- | ----------- | ----- | ------------ | -------- |
| [01-settings Settings and UI](tasks/01-settings.md)              | in_progress | agent | none         | adapters |
| [02-models ML OCR adapters](tasks/02-models.md)                  | in_progress | agent | none         | adapters |
| [03-native Native OCR adapters](tasks/03-native.md)              | in_progress | agent | none         | adapters |
| [04-integrate Integration and comparison](tasks/04-integrate.md) | in_progress | root  | 01–03        | adapters |

Integration: 01 + 02 + 03 -> 04. Root owns shared runtime bridge and final acceptance.

Risks: large downloads, transformers incompatibility, OS-specific engines, original input location. Existing working tree is dirty; preserve all prior modifications.

Verification: schema roundtrip, engine dispatch isolation, source geometry preservation, cancellation, focused tests, typecheck/build, actual wide/narrow settings QA, all 11 real inference runs with errors separate from results, comparison report. Human-reviewed TSV is a reference with unverified provenance, not automatic ground truth.

Completion: [ ] all engines selectable [ ] runtime working [ ] checks [ ] 11-run report [ ] local app updated if packaging succeeds.

Progress: user confirmed engine addition and input folder. Source inspection found original chapter under /Volumes/exssd/Comic/orig/Blush-DC; must map exact chapter before execution.

- 05 benchmark preparation and extra-engine inference delegated to native agent after 03; root retains old 3 engines and final report review. See [05](tasks/05-benchmark.md).

Verification integration note: pre-existing local CLI consumers required measured per-file architecture budgets appPaths39 and settingsStore33; their behavior and global ceilings remain unchanged. README was formatted without dropping prior user changes.

## Verified outcome (2026-11-18)

- Added eight explicit engine IDs; 11 UI choices total. Hayai external is the same weight hash with different pinned model code/beam search.
- Added isolated Python worker, immutable region validation, session ownership/cancellation, per-engine cache identity, model-load checks, platform availability and progress labels. Extra model assets and runtime live on exssd.
- Snapshot: 16 original pages, 49 fixed existing blocks. All 11 engines completed (539 block outputs). Reference TSV is unverified; no accuracy ranking. Whole-block crops disadvantage line recognizers. Existing Paddle includes detection/filtering; Hunyuan F16 Metal31.42s is separately labelled from CPU engines. Partial CPU Hunyuan trial retained separately.
- User deliverable: `/Volumes/exssd/Comic/trans/Blush-DC-Chapter-04/OCR-comparison-20261118/benchmark-comparison.html`, combined TSV and 11 engine TSVs. All originals/chapter state hashes unchanged; delivery inventory hashes verified.
- Relevant suite: 142 passed,20 platform-skipped; Python adapter/geometry tests14 passed. Real compiled Electron extra session successfully read7 fixed blocks via ScreenAI, preserving geometry and engine identity. Settings and report wide/narrow screenshots reviewed. Build passed.
- Full `npm run check` passed static gates through dead-code checks, but native import-source-runner prerequisite failed because `cargo` is not installed. No bypass or lowered global policy. Full Vitest suite and installer repair tests tracked separately.
- A new macOS app bundle is being signed/staged. Existing installed app remains running; native CUA capture failed (`SCStreamErrorDomain -3811`), so user was asked to save/quit or retain the build. Do not overwrite the live app until its exit is verified.

Final acceptance pending: installer repair focused tests, full test summary, latest runtime staged/signature verified; installed-app swap awaits user exit. No commit, push or public release.

Final verification update: repaired installer tests4/4 and combined final-focused tests24/24 pass; Python14/14 pass. Staged macOS app passed codesign --verify --deep --strict and actual packaged ScreenAI model-load test. Runtime repair and segment containment changes copied to final signed external runtime. Existing app PID14136 still running; installed swap pending user response.

Broad-suite note: the optional unfiltered Vitest run was interrupted after seven minutes of unrelated MCP tests when scoped OCR/session/installer coverage and signed package verification were complete; it is NOT reported as passing. Full repository acceptance remains incomplete (cargo prerequisite absent). Targeted test and real-inference evidence above are the acceptance scope for this local OCR build.

Current handoff: source implementation and signed local build complete; 11-engine comparison delivered. `/Applications/CarrotMangaTranslator.app` remains unchanged because user has not yet confirmed saving/quitting the running app. The staged signed app is `.tmp/ocr-comparison-20261118/package/mac-arm64/CarrotMangaTranslator.app`. Next step is verify installed process exit, preserve old app backup, copy staged app, verify signature and runtime, then launch if appropriate.

## Installation completed

User confirmed saved/closed app. Verified installed process exited; staged new app then replaced `/Applications/CarrotMangaTranslator.app`. Previous app preserved at `/Volumes/exssd/AI/carrot-translation/app-backups/20261118-before-extra-ocr/CarrotMangaTranslator.app`; old Python bytecode cache changes required refreshing its ad-hoc signature. Both installed app and backup passed deep strict signature verification. Settings and chapter hashes unchanged across installation. Installed ASAR contains all eight added IDs; installed external runtime model-load smoke passed using packaged Electron Node mode and packaged dependency resolution. App is left closed for the user to open. Installation evidence: `.tmp/ocr-comparison-20261118/installed-app.json`, `installed-runtime-smoke.json`.

Outcome complete: local app updated, comparison delivered; repository-wide check limitation remains documented above.
