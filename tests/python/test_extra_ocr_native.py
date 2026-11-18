"""Integrity and failure boundaries for native adapters; no models required."""
import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

MODULE_PATH = Path(__file__).resolve().parents[2] / 'src/main/runtime/extra_ocr_native.py'
spec = importlib.util.spec_from_file_location('extra_ocr_native', MODULE_PATH)
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)


class NativeIntegrityTests(unittest.TestCase):
    def test_modified_binary_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            file = root / 'binary'
            file.write_bytes(b'original')
            inventory = {'binary': {'size': 8, 'sha256': hashlib.sha256(b'original').hexdigest()}}
            native._verify_inventory(root, inventory)
            file.write_bytes(b'modified')
            with self.assertRaisesRegex(RuntimeError, 'integrity failure'):
                native._verify_inventory(root, inventory)

    def test_symlink_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'original').write_bytes(b'x')
            (root / 'binary').symlink_to(root / 'original')
            inventory = {'binary': {'size': 1, 'sha256': hashlib.sha256(b'x').hexdigest()}}
            with self.assertRaisesRegex(RuntimeError, 'integrity failure'):
                native._verify_inventory(root, inventory)

    def test_unavailable_platform_never_substitutes_engine(self):
        with patch.object(native.sys, 'platform', 'linux'):
            with self.assertRaisesRegex(RuntimeError, 'requires macOS'):
                native.load_recognizer('macos_ocr', 'cpu', '/unused')

    def test_unavailable_architecture_never_loads_native_code(self):
        with patch.object(native.sys, 'platform', 'darwin'), patch.object(native.platform, 'machine', return_value='x86_64'):
            with self.assertRaisesRegex(RuntimeError, 'native Apple Silicon'):
                native.load_recognizer('google_screen_ai_ocr', 'cpu', '/unused')

    def test_unknown_engine_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Unknown native'):
            native.load_recognizer('wrong', 'cpu', '/unused')


if __name__ == '__main__':
    unittest.main()
