"""Adapters to manually provisioned, pinned upstream OCR runtimes."""
import importlib.util
import os
import platform
import sys
from pathlib import Path

NAR_REVISION = "81ff4f3313263d1da349946a9dd20d14e0fb0e66"
BABERU_REVISION = "b9868433dbda3ed9ba1357d008599ff4ada873d5"


def model_home(name):
    value = os.environ.get(name, "")
    path = Path(value)
    if not value or not path.is_absolute() or not path.is_dir():
        raise ValueError(f"Set {name} to the absolute local checkout (docs/local-extra-models.md).")
    return path


def load_local_recognizer(engine):
    if engine == "manga_ocr_nar_small":
        root = model_home("MGT_NAR_SMALL_ROOT")
        if not (root / "manga_ocr_nar_small" / "__init__.py").is_file():
            raise FileNotFoundError("NAR-Small inference package is missing from its local checkout.")
        use_coreml = (
            sys.platform == "darwin"
            and platform.machine() == "arm64"
            and int(platform.mac_ver()[0].split(".")[0] or "0") >= 15
        )
        backend = "coreml" if use_coreml else "onnx"
        sys.path.insert(0, str(root))
        from manga_ocr_nar_small import MangaOcrNarSmall
        reader = MangaOcrNarSmall(backend=backend, model_dir=root)
        repo, revision = "muscgab/manga-ocr-nar-small", NAR_REVISION
    elif engine == "baberu_ocr":
        root = model_home("MGT_BABERU_OCR_ROOT")
        script = root / "onnx_infer.py"
        if not script.is_file():
            raise FileNotFoundError("Baberu 1.2 onnx_infer.py is missing from its local checkout.")
        spec = importlib.util.spec_from_file_location("mgt_baberu_onnx", script)
        if spec is None or spec.loader is None:
            raise ImportError("Could not load the Baberu ONNX inference adapter.")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        reader = module.BaberuOnnxOCR(root / "onnx", root / "tokenizer")
        backend = "onnx-cpu"
        repo, revision = "genshiai-daichi/baberu-ocr", BABERU_REVISION
    else:
        raise ValueError(f"Unsupported local OCR engine: {engine}")

    def recognize(image):
        return reader(image.convert("RGB"))

    recognize.identity = {
        "repository": repo,
        "recommendedRevision": revision,
        "actualDevice": backend,
        "assetSource": "user-provisioned-local",
    }
    return recognize
