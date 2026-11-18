# 01-settings: Settings and UI

Status: review
Owner: settings agent
Dependencies: none (04 integrates 01–03)
Parallel group: adapters
Complexity: high

## Goal and requirements

Add IDs, validation, normalization, labels, selector, platform capability messaging. Preserve existing behavior. Typecheck and real component wide/narrow QA.

## Contract

Engine IDs: manga_ocr, mit48px, mit48px_ctc, hayai_ocr_v2, paddleocr_vl_manga, ppv6_onnx, google_screen_ai_ocr, macos_ocr. Existing hayai/hunyuan/paddle-legacy stay intact. New engines share extra-regions provider and existing region detector. Python CLI extra-ocr.py --engine ID --image PATH --regions PATH --output PATH --device cpu|gpu --source-language ja --cache-dir PATH. Input: Hayai region manifest. Output: Hayai-compatible items/effectRegions with geometry locked, engine identity diagnostics. Root owns CLI, TS orchestration, environment provisioning and final integration. Python adapters export load_recognizer(engine, device, cache_dir) returning callable PIL RGB image -> str; lazy imports, no package/model install at import time. Engine loading errors propagate; never substitute another engine.

## Ownership

src/shared/**, src/renderer/**, settings-focused tests
Preserve all preexisting dirty files; do not edit unrelated user changes. Read AGENTS.md. No release, commit, or source/library deletion.

## Acceptance / tests

Real inference where possible; error states explicit. Run focused tests. Report exact changed files, commands/results, limitations and dependency versions. No fake success or silently different models.

## Handoff

Return changed files, checks, model/runtime paths, decisions, risks and integration instructions.

## Handoff evidence

- Added eight stable engine IDs, shared registry/type guard and extra-regions provider; IPC enum schemas consume the registry automatically. Main appSettingsResolvers normalization updated by coordinator authorization.
- Settings OCR section presents all 11 engines using existing primitives, disables macOS-only choice elsewhere, hides irrelevant manual device settings for native engines, and includes five-language descriptions.
- `npm run typecheck`: passed. `npm run build`: passed (font runtime assets are downloaded on first use; existing bundle-size warning).
- `npx vitest run tests/extraOcrSettings.test.tsx tests/hardwareSettingsPanel.test.tsx`: 22 passed. Two platform-specific appSettings test files additionally attempted: 38 tests skipped on macOS.
- Focused ESLint: passed. OcrSettingsSection shortened by passing its existing typed props to children; DOM unchanged.
- Actual production component QA 1400x900 and 640x760: screenshots inspected, no clipping/overlap/horizontal overflow; `.tmp/ocr-comparison-20261118/settings-wide.png` and `settings-narrow.png`. Temporary QA source removed.
- Main runtime routing and cache isolation remain coordinator-owned. Extra engine rendererKeyPrefix uses existing `ocr`; display names/descriptions identify actual selected engine.

- Coordinator-requested follow-up: `extra-regions-v1` producer added to shared review type and IPC v1/v2/v3 schemas. Validation test confirms identity survives normalization.
- Final focused run includes `tests/soundEffectReview.test.ts`: 51 tests passed across 3 files; focused ESLint passed after final edits.

## Integration audit follow-up

- Fixed production page-workflow admission to use the shared region-engine predicate; previously the eight new engines were rejected before execution. Added real start/resume workflow fixtures for all eight plus Hayai.
- Prompt headers and preparation/batch/completion/no-text status now name the selected engine; localized status interpolation added in five languages. Fixed Screen AI display-name parity between CJS and shared registry.
- `extraOcrIntegration` verifies all eight engines preserve locked translation slots, reject Paddle-only operations, ignore stale managed providers, isolate cache entries and reject mixed batches. Combined policy/workflow/cache/fixed-block test run: 55 passed.
- Narrow architecture exception: pageWorkflowJob directly imports shared region-engine predicate, measured runtimeImports 15→16. This reuses the canonical engine classification instead of a duplicated allowlist or forwarding helper. Global budgets unchanged.

- Persistent extra OCR sessions now claim exclusive model ownership for OCR workflow stages, matching the existing Hunyuan lifetime rule. Non-OCR review stages remain nonexclusive. This prevents resident OCR models overlapping other local model jobs. Integration + persistence + session suite: 31 passed. Focused ESLint passed.
- Final audit identified preexisting CLI `translateMangaOptions.ts` accepts only hayai/hunyuan; coordinator notified if CLI comparison needs additional choices. No further app admission gates were found.

- Availability follow-up: Screen AI is disabled on non-Apple hardware alongside macOS OCR, matching the current mac-arm64 adapter. Five-language descriptions explicitly state Apple Silicon support. Added disabled/enabled UI assertions.
- Checkpoint follow-up: disk-backed cancellation/resume cases now include Manga OCR (ready) and macOS OCR (translated), preserving extra-regions effect review. Combined availability/checkpoint suite: 31 tests passed; focused ESLint passed. Layout unchanged from inspected screenshots.
