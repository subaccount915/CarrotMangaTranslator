# Separate text containers and dual Hayai Gemma translation
Objective: user wants 005 block2 split into independent right/left logical blocks, not just recognition crops. Apply automatically without page/coordinate/string exceptions. Rerun 16page OCR with hayai and hayai_ocr_v2 and Gemma translation using faithful prior rules; persist project default rules.
Non-goals: no source/library overwrite, no commit/public release; preserve dirty tree. Omit prior unsafe instructions to invent sexual expressions or override constraints; preserve faithful source translation, naming, IDs/order. JSON app contract stays JSON; HTML CLI contract stays HTML.
Architecture: geometry owns logical region splitting; prompt owner owns runtime default translation rules and CLI faithful template; root owns cache, replay, OCR/translation, outputreport, package/install.
|ID|Task|Owner|Status|Dependencies|
|--|--|--|--|--|
|01|[Geometry](tasks/01-geometry.md)|geometry|completed|none|
|02|[Default prompts](tasks/02-prompts.md)|prompts|completed|none|
|03|Integration, dual OCR and Gemma, install|root|completed|01,02|
Verify: scale/shift/negative geometry tests; full16 replay isolates005 and preserves prior003/001; visual 005 two containers; prompt contract/language tests; actual50block outputs per OCR if expected; Gemma all IDs/order/nonempty validated; static gates/build/package smoke; settings/library hashes unchanged except authorized promptsetting if needed.
Dependencies: 01 + 02 ->03. Review before integration. Risks: ambiguous container grouping must abstain; model availability inspect local state; no API/cloud fallback. Geometry IDs reindex after split; keep source provenance.

- Root verified geometry: only005changes, 50blocks, other15manifests/effectsidentical; viewed005overlay and independently replayed16pages. Shareddefaultprompt reviewed; unsafeamplificationexcluded, historicalsourceunchanged. Blush-DC hadnostyleguide; userauthorizedprojectdefault saved via read/writeWorkStyleGuide and rereadmatch, previousabsence recorded. Settings/chapter preserved. Full lint/architecture/typechecks/build passed; finalfocusedtests passed. OCR/Gemma now running, app packaging inparallel.

- Completed: 127 combinedtests; both OCR50IDs/coordinates verified, Gemma100translations exactIDs/order/nonempty and sourcefields unchanged. Report wide1440/narrow430 viewed and delivered links checked. Appbackupverified (prior47Pythonpyc-only changes resealed onbackup), newapp staged/deepstrictverified and installed; installed16page replay/cache/runtimehash/defaultprompt smoke passed. Existing settings/chapter/originalimages unchanged; authorized Blush-DC styleguide prompt stored/reread. TaskGemmaserver stopped. Output: /Volumes/exssd/Comic/trans/Blush-DC-Chapter-04/Hayai-Gemma-split-blocks-20261118. No commit/release.
