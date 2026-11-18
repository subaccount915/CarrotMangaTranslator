"""Boundary tests: reject corrupted assets and unavailable explicit devices."""
import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

PATH = Path(__file__).resolve().parents[2] / 'src/main/runtime/extra_ocr_models.py'
spec = importlib.util.spec_from_file_location('extra_ocr_models', PATH)
models = importlib.util.module_from_spec(spec)
spec.loader.exec_module(models)


class ExtraOcrModelBoundaries(unittest.TestCase):
    def test_corrupt_model_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'model'
            path.write_bytes(b'expected')
            checksum = hashlib.sha256(b'expected').hexdigest()
            models._verify(path, checksum)
            path.write_bytes(b'corrupt')
            with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
                models._verify(path, checksum)

    def test_unknown_engine_fails_before_cache_creation(self):
        with tempfile.TemporaryDirectory() as directory:
            cache = Path(directory) / 'not-created'
            with self.assertRaisesRegex(ValueError, 'Unknown ML OCR'):
                models.load_recognizer('made_up_engine', 'cpu', cache)
            self.assertFalse(cache.exists())

    def test_explicit_gpu_never_silently_uses_cpu(self):
        fake = SimpleNamespace(cuda=SimpleNamespace(is_available=lambda: False), backends=SimpleNamespace(mps=SimpleNamespace(is_available=lambda: False)))
        with patch.dict('sys.modules', {'torch': fake}):
            self.assertEqual(models._torch_device('cpu'), 'cpu')
            with self.assertRaisesRegex(RuntimeError, 'GPU is unavailable'):
                models._torch_device('gpu')
            with self.assertRaisesRegex(ValueError, 'Unsupported OCR device'):
                models._torch_device('automatic')


if __name__ == '__main__':
    unittest.main()
