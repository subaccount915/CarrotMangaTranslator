"""Local native OCR adapters; no image is sent to a network service.

Screen AI bridge adapted from BallonsTranslator (GPL-3.0); see vendor NOTICE.
Imports and binary downloads occur only when the selected engine is loaded.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import platform
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

SCREEN_AI_INSTANCE = 'jNMa9KG2moiy1HFhhW02pF-cX1iwqm30DgKX2PjKkEUC'
SCREEN_AI_SHA256 = '8cd31af4a1b69a88b2d47161856d36a45f9c5f58b0aa6df40e0297d8f8ca9045'
SCREEN_AI_URL = ('https://chrome-infra-packages.appspot.com/dl/chromium/third_party/'
                 f'screen-ai/mac-arm64/+/{SCREEN_AI_INSTANCE}')


def load_recognizer(engine, device, cache_dir):
    """Return an image-to-text callable with explicit native device identity."""
    if engine not in ('macos_ocr', 'google_screen_ai_ocr'):
        raise ValueError(f'Unknown native OCR engine: {engine}')
    if sys.platform != 'darwin':
        raise RuntimeError(f'{engine} adapter currently requires macOS')
    if engine == 'macos_ocr':
        return AppleVisionRecognizer()
    if platform.machine().lower() not in ('arm64', 'aarch64'):
        raise RuntimeError('Pinned Screen AI runtime requires native Apple Silicon Python')
    resource_dir = ensure_screen_ai(Path(cache_dir))
    from extra_ocr_native_vendor.screen_ai_bridge import ScreenAIRecognizer
    return ScreenAIRecognizer(resource_dir)


def _sha256(path):
    with open(path, 'rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def ensure_screen_ai(cache_dir):
    """Fetch immutable bytes, check inventory, atomically install under cache_dir."""
    root = cache_dir / 'screen-ai' / SCREEN_AI_SHA256[:16]
    inventory_path = Path(__file__).with_name('extra_ocr_native_vendor') / 'screen-ai-mac-arm64.json'
    inventory = json.loads(inventory_path.read_text(encoding='utf-8'))
    if root.exists():
        _verify_inventory(root, inventory)
        return root / 'resources'
    root.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.install-', dir=root.parent) as temporary:
        stage = Path(temporary)
        archive = stage / 'package.zip'
        # A previously downloaded exact package can be reused, but must verify.
        cached = cache_dir / 'screen-ai' / 'mac-arm64.zip'
        if cached.is_file() and _sha256(cached) == SCREEN_AI_SHA256:
            shutil.copyfile(cached, archive)
        else:
            print('Downloading pinned Google Screen AI runtime', file=sys.stderr, flush=True)
            with urllib.request.urlopen(SCREEN_AI_URL, timeout=120) as response, archive.open('wb') as output:
                shutil.copyfileobj(response, output)
        if _sha256(archive) != SCREEN_AI_SHA256:
            raise RuntimeError('Screen AI package SHA-256 verification failed')
        extracted = stage / 'extracted'
        with zipfile.ZipFile(archive) as package:
            for name in inventory:
                path = Path(name)
                if path.is_absolute() or '..' in path.parts:
                    raise RuntimeError('Unsafe Screen AI resource path')
                target = extracted / path
                target.parent.mkdir(parents=True, exist_ok=True)
                with package.open(name) as source, target.open('wb') as output:
                    shutil.copyfileobj(source, output)
        _verify_inventory(extracted, inventory)
        try:
            extracted.rename(root)
        except OSError:
            if not root.exists():
                raise
            _verify_inventory(root, inventory)
    return root / 'resources'


def _verify_inventory(root, inventory):
    for name, expected in inventory.items():
        target = root / name
        if (not target.is_file() or target.is_symlink()
                or target.stat().st_size != expected['size']
                or _sha256(target) != expected['sha256']):
            raise RuntimeError(f'Screen AI resource integrity failure: {name}')


class AppleVisionRecognizer:
    """Accurate Apple Vision recognition, Japanese language with system fallback."""
    def __init__(self):
        import Vision
        import objc
        self.Vision = Vision
        self.objc = objc
        self.source_language = 'ja'
        self.identity = {'engine': 'macos_ocr', 'backend': 'Apple Vision',
                         'osVersion': platform.mac_ver()[0], 'device': 'system-managed'}

    def set_source_language(self, language):
        self.source_language = language or 'auto'

    def __call__(self, image):
        buffer = io.BytesIO()
        image.convert('RGB').save(buffer, format='PNG')
        with self.objc.autorelease_pool():
            request = self.Vision.VNRecognizeTextRequest.alloc().init()
            request.setRecognitionLevel_(self.Vision.VNRequestTextRecognitionLevelAccurate)
            request.setUsesLanguageCorrection_(False)
            languages, error = request.supportedRecognitionLanguagesAndReturnError_(None)
            if error:
                raise RuntimeError(f'Apple Vision languages: {error}')
            aliases = {'ja': 'ja-JP', 'en': 'en-US', 'ko': 'ko-KR',
                       'zh': 'zh-Hans', 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant'}
            language = aliases.get(self.source_language, self.source_language)
            if language == 'auto':
                request.setAutomaticallyDetectsLanguage_(True)
                selected = list(languages)
            elif language in languages:
                selected = [language]
                request.setRecognitionLanguages_(selected)
            else:
                raise RuntimeError(f'Apple Vision does not support requested OCR language: {language}')
            self.identity['revision'] = int(request.revision())
            self.identity['languages'] = selected
            handler = self.Vision.VNImageRequestHandler.alloc().initWithData_options_(buffer.getvalue(), None)
            ok, error = handler.performRequests_error_([request], None)
            if not ok or error:
                raise RuntimeError(f'Apple Vision recognition failed: {error}')
            texts = []
            for observation in request.results() or []:
                candidates = observation.topCandidates_(1)
                if candidates:
                    texts.append(str(candidates[0].string()))
            return '\n'.join(texts)
