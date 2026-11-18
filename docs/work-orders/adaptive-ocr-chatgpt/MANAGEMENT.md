# Adaptive OCR and ChatGPT
Objective: automated fixes for003/005regions and016dense Hayai input, ChatGPT OCR using existing connection, full16page comparison of hayai/hayai_ocr_v2/manga_ocr/google_screen_ai_ocr/paddle-legacy/chatgpt.
Non-goals: no page/coordinate/text hardcodes; no library overwrites; no publicrelease; preserve dirtyworktree. No subscription/API route substitution without userdecision.
Architecture: shared detector geometry remains characterized; segment crops preserve logicalblocks and source IDs. Existing recognitionBboxes contract preferred. Densehorizontal text line planner must infer localimage structure, avoid manga vertical dialogue damage. ChatGPT engine uses existing isolated Codex client with authenticated app connection, fixed region IDs and schema validated OCR-only response.

|ID|Work|Status|Owner|Dependency|Group|
|---|---|---|---|---|---|
|01|[Geometry](tasks/01-first-unit.md)|completed|geometry|none|A|
|02|[Hayai dense lines](tasks/02-hayai.md)|completed|hayai|none|A|
|03|[ChatGPT engine](tasks/03-chatgpt.md)|completed|chatgpt|none|A|
|04|Integration/replay/6engine comparison/localinstall|completed|root|01,02,03|B|

Ownership: geometry owns textDetection + focusedfixtures; Hayai owns Pythonrecognition runtime + Pythontests; ChatGPT owns registry/settings/UI/i18n and TS orchestration/runtimeprofiles + focusedtests; root owns caches after coordination, benchmark tooling and finalacceptance.
Verification: real raw16detector replay vs frozen previous output; oldtitlefix preserved;003glyphretention;005childcolumns/right-to-left order; normalblocks unchanged or individuallyreviewed; scale/translation/negativefixtures; dense28lineexample vs normal dialogue; actual6engine runs including existingChatGPT connection; geometryIDs/source/settings hashes; typecheck/lint/architecture/build and UIQA; installedpackage smoke.
Dependencies: three independent implementationunits -> integratedtests -> benchmark -> localinstall. New geometry cache version must update root afterinterfacesfinal. Modelusage may be rate limited; report realerrors, never fabricate/switchprovider. Cloud OCR execution explicitly authorized by latestuserrequest.
Progress: reviewed priorinvestigation at docs/ocr-issue-investigation-20261118.md; raw16detector captures under .tmp/title-region-regrouping/detections; previousfrozen manifests .tmp/title-region-regrouping/corrected. Root will snapshot finalprevioussource before edits.

- Root review: geometry final16replay changes003/005only; all27effects/other14pages/001titlefix preserved. Reviewed croppedoverlays.005logicalsentencebbox stays, recognitionsegments3 leafcolumns. Addedmax8contractguard/8positive9negative tests perrootreview.
- Hayai final13new +21existing Python tests; all49raw+paddedcrop routing only01628lines; actualbothmodels readidenticaltext. Newcacheversionadaptive-ocr-v2 includesrecognitionchanges.
- ChatGPT existingconfiguredgpt-5.6-sol low realglobalconnectionprobe passed. Apphome unauthenticated: userauthorizedexistingconnection reuse implementedauth-only import intoisolatedapphome,0600/nooverwrite/ChatGPT-only/noAPIkey; newenginesession smoke read002correctly. Globalsourceconfig/tools/history not imported. Rootcache recordsmodel+effort; nofallback.
- Priorbenchmark documentation correction: oldHayai/Paddle didnotaddwhite16padding despitepriorreportdescription. Newreport labelsactualproductionpreprocessing anddoesnotclaim identicalpixelpadding/speedranking.

- Rootfullfocused150tests pass; additional finalprotocol/cache27tests pass. Rootvisuallyreviewed productionsettingsQA1440/430, nooverflow. Buildpassed. Fullstaticgates found cachecomplexity(fixed using sharedkeylist), one settingsformlinebudget and SettingsViewcompositionimports(agentrefactoring); appPaths measuredone-newconsumer ceiling40 documented withoutglobalbudget changes.
- Sixenginebenchmark started afterfunctionalimplementation/build acceptance, whilelocalizedUIcompositioncleanup pending. Sharedfinalsnapshot16pages49blocks; productionHayaiprocess_page honorssegmentcrops anddenseplanner. ChatGPT usesexisting appisolatedauth andsettings-selectedmodel, nofallback.

- Final source acceptance: 162 focused Vitest tests, 13 dense-line Python tests; full lint, architecture dependency/budget check, renderer/Electron typecheck and production build all passed. IPC/pipeline layer violation resolved through existing authentication runtime gateway. Production UI and comparison report viewed at 1440/430 widths.
- Six engine comparison completed: 16 pages, 49 output records per engine (294 total). Empty OCR outputs: Screen AI 2, Paddle legacy 12, ChatGPT 1 (003 block1); others0. Cloud model gpt-5.6-sol low, existing app connection. Delivered HTML/TSV/images/raw outputs under chapter OCR-comparison-adaptive-chatgpt-20261118; all report links/images verified. No gold transcription, no new accuracy ranking inferred.

- Installed final app after closed-process check and rollback-ready backup. Staged/installed deep strict signatures passed, bundled geometry replay16pages and Pythonruntime hashes matched. Packaged ChatGPT actual002OCR returned2nonemptyblocks after correcting test harness process.resourcesPath. Backup prior152Pythonbytecode cache changes verified as pyc-only; backup adhocsignature refreshed and deepverified. Final settings/chapter SHA256 unchanged. App left closed. Complete.
