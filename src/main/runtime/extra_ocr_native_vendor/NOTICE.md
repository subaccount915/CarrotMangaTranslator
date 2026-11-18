# Native OCR attribution

Screen AI ctypes/Skia bridge is adapted from dmMaze/BallonsTranslator, commit 02075ac1397e604f81d9158f660ec4db2669cd06, `ballontranslator/modules/ocr/ocr_screen_ai.py`, GPL-3.0. Generated `chrome_screen_ai_pb2.py` is copied unchanged from that commit. See LICENSE-BallonsTranslator.

Screen AI binary/models are downloaded separately from Chromium CIPD, immutable instance `jNMa9KG2moiy1HFhhW02pF-cX1iwqm30DgKX2PjKkEUC`. Download retains resources/THIRD_PARTY_LICENSES and README; binary/model terms are those included with the package, not the wrapper GPL. Package SHA256: `8cd31af4a1b69a88b2d47161856d36a45f9c5f58b0aa6df40e0297d8f8ca9045`. Extracted resource hashes are in screen-ai-mac-arm64.json.

Apple Vision adapter uses the operating system framework via PyObjC; no Apple model redistributed.
