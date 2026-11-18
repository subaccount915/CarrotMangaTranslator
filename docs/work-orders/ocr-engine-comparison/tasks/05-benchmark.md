# 05: Fixed chapter benchmark

Status: completed
Owner: native agent
Dependencies: 02/03 for engine availability; source preparation independent
Parallel group: comparison
Complexity: high

Goal: snapshot 16 original pages and 49 app blocks for chapter 64d3b218-8ab2-4ac8-b294-556fb48364fe; generate all 8 added engine outputs using root extra-ocr.py. Root handles existing engines, integration and final review.

Own scripts/compare-extra-ocr.py, .tmp/ocr-comparison-20261118 input artifacts and benchmark-* files only. Do not modify source/library or shared adapters. Read source chapter JSON under /Users/woo/Library/Application Support/manga-gemma-translator/library/works/a3169ccc-890e-4d6c-aa37-39d4b7133ac2/chapters/64d3b218-8ab2-4ac8-b294-556fb48364fe/chapter.json. User-selected output folder /Volumes/exssd/Comic/trans/Blush-DC-Chapter-04. Copy original imagePath, never inpainted/translated output. Convert normalized_1000 coordinates; preserve recognitionBboxes when valid. Include block IDs mapping and source hashes. No accuracy claims from reviewed TSV; use as unverified reference only.

Use CLI --batch list of {image,regions,output}; --cache-dir /Volumes/exssd/AI/carrot-translation/extra-ocr-models, Python /Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python. Run sequentially CPU, retain load vs inference timing and failures separately. Every run records identity, timings, outputs and logs; no silent substitutions. Models agent doing single-crop smoke first, coordinate to avoid memory contention. Root will supply old 3 results later; build readable side-by-side HTML and TSV after successful runs. Inputs/images should be local portable artifact files. Tests validate source count and ID matching. Report all exact paths and failures.
