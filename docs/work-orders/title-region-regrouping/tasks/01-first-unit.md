# 01 Geometry
Status: completed. Owner geometry agent. Complexity high. Dependencies none. Group A.
Goal: production automatic split/rejoin for page001 第4話 + 悔 / 逅。 to 第4話 / 悔逅。 based on visual geometry, not strings/page IDs. Follow AGENTS protected characterization requirements.
Ownership src/main/textDetection/* and focused geometry tests/fixtures only. Do not edit scripts or management. Inspect existing helpers/prepass and use detector masks/evidence. Known-block crops unchanged. No global distance relaxation. Capture agent produces raw .tmp/title-region-regrouping/detections/001.json etc; coordinate required inputs with root.
Acceptance: intended title fix demonstrated through production path; normal page regions unchanged or any changes individually justified; conservative negative tests, deterministic geometry/provenance, no overlap/invalid coords; cache changes identified for root integration.
Commands: existing relevant Vitest suites plus new regression suite. Report files, test results, algorithm thresholds, real fixture evidence and risks. Do not hardcode coordinates or title strings; rollback isolated code edits only.

Acceptance: root confirmed119combined tests, final16page raw detector replay, only001changed and all27effects unchanged, full lint/build/architecture pass.
