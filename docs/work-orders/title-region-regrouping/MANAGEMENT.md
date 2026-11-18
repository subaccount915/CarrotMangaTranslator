# Title region regrouping
Objective: automatically separate the chapter label from a horizontally shared title, preserve normal blocks, rerun all 11 OCR engines on common corrected regions.
Non-goals: no library mutation, no semantic title hardcoding, no global proximity merge, no release. Preserve dirty worktree.
Architecture: characterize production detector evidence, add conservative geometry-based postprocessing at the shared region prepass; keep known-block crops immutable. Original geometry remains protected and parity tested.

| ID | Work | Status | Owner | Depends | Group |
|---|---|---|---|---|---|
| 01 | [Geometry](tasks/01-first-unit.md) | completed | geometry agent | none | A |
| 02 | [Capture and comparison](tasks/02-comparison.md) | completed | root (agent handoff) | none for capture; 01 for final | A |
| 03 | Integration / tests / local build | completed | root | 01,02 | B |

Contract: capture raw ComicPageDetectionResult for all 16 originals under .tmp/title-region-regrouping/detections/001.json etc. Old/new manifests evaluated on identical raw detections. Final comparison must distinguish freshly detected regions from former saved blocks, never claim old saved geometry is detector parity. Root owns integration and management.
Verification: all existing geometry characterization tests; adversarial no-merge tests; all 16 old/new region geometry comparisons plus visual overlays for changes; 11 engines common input and source hash preservation; typechecks/lint/build. No guaranteed accuracy score without ground truth.
Risk: page artwork and title styling can resemble effects; require evidence and conservative abstention. Existing cached results must invalidate for changed geometry. Final delivery separate directory preserves prior benchmark.
Progress: implementation planning and repository inspection complete; implementation and read-only capture begin.

- Root baseline acceptance: soundEffectReview, hayaiKnownBlockCrop, extraOcrIntegration: 50 tests passed before geometry edits. New cache regression plus hunyuanRuntime: 24 passed; electron typecheck passed. Region OCR cache now requires title-regrouping-v1; legacy Paddle contract untouched.
- Actual detector reproduced page001 saved coordinates; one blank mask scanline separates narrow chapter label from wider lower glyph aligned with horizontal peer. Candidate algorithm will use this visual evidence conservatively.

- Final production algorithm frozen: conservative uncontained mask split at empty row, narrow vertical upper label/wider square lower glyph, unique aligned horizontal peer, reject other-region intersections and ambiguous plans. Padding capped inside empty strip for scale safety. No content, filename, coordinate hardcoding. Full title read as one crop.
- Geometry agent 52 focused tests passed including10 new cases (real fixture pixel retention, effects parity, missing/ambiguous peers, contiguous masks, balloon ownership, translation and0.5/1/2scale). Root reviewing final16 replay and broader runtime suite.

- Final replay:16pages49dialogue27effects; only001's2dialogue regions change, other15pages and all27effects exactly equal. Saved49bboxes agree with frozen detector baseline within0.001px numeric roundtrip tolerance. Root visually reviewed final overlay001.
- Root final focused suite:119passed across9files. Full ESLint, architecture checks, targeted formatting, Electron typecheck and npm build passed. Local macOS packaging in progress; no public release/commit/push.
- New cache version applies future region OCR; existing saved user blocks/translation checkpoint results are intentionally not rewritten. Users rerun automatic detection to regenerate existing saved blocks.

- Final production-config local package passed deep strict codesign verification and actual packaged Electron16page geometry/cache compatibility smoke. Initial CLI invocation omitted explicit CJS config; rejected nonproduction bundle was never installed.
- Comparison agent stopped at usage limit after launching8-engine batch; root resumed management, verified all8 completed49blocks each, and ran oldHayai/Paddle plus Hunyuan sequentially.

## Completion
- All11OCR engines completed16pages49common corrected regions (539outputs); every output ID/geometry checked. Firstpage Hunyuan reads 第4話 / 悔逅。; otherengines retain genuine glyph errors. No accuracy ranking without gold labels.
- Delivered430files withSHA256manifest and115valid local links: `/Volumes/exssd/Comic/trans/Blush-DC-Chapter-04/OCR-comparison-title-regrouped-20261118`. Main report `comparison/benchmark-comparison.html`; geometry report `geometry-comparison.html`. Wide/narrow report captures reviewed; layout readable with table-level horizontalscroll.
- Installed `/Applications/CarrotMangaTranslator.app`; deep strictcodesign passes and installed Electron executes16page geometry parity/cache smoke. Previousapp `/Volumes/exssd/AI/carrot-translation/app-backups/20261118-before-title-regrouping/CarrotMangaTranslator.app`; existing Python bytecode cache modifications required refreshing backup ad-hoc resource signature before verification. Existing app was closed and remains closed.
- Settings/chapter hashes unchanged after installation. Originalimages and oldcomparison preserved. No commit, push or publicrelease. Tests acceptance scope119focused plus lint/typecheck/architecture/build, not entire repository test suite.
- All requested work complete. Future automatic detection uses conservative regrouping; saved user blocks remain untouched. Limit: validated chapter and adversarial fixtures, not universal title layouts.
