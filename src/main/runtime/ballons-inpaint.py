"""JSON-lines adapter for an independently installed BallonsTranslator checkout."""

from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path
from types import ModuleType, SimpleNamespace
import ctypes
import hashlib
import importlib
import json
import logging
import os
import sys
import time

import cv2
import numpy as np
import torch


MODEL_SHA256 = {
    "lama_large_512px": "11d30fbb3000fb2eceae318b75d9ced9229d99ae990a7f8b3ac35c8d31f2c935",
    "lama_mpe": "d625aa1b3e0d0408acfd6928aa84f005867aa8dbb9162480346a4e20660786cc",
}


@dataclass
class TextBlock:
    xyxy: tuple


class BaseModule:
    """The fields used by Ballons' inpainting classes outside their desktop registry."""

    def __init__(self, **params):
        self.params = deepcopy(getattr(type(self), "params", {}))
        for name, value in params.items():
            self.params[name]["value"] = value
        self.logger = logging.getLogger(type(self).__name__)

    def all_model_loaded(self):
        return True


def register_module(name, directory=None, **attributes):
    module = ModuleType(name)
    if directory is not None:
        module.__path__ = [str(directory)]
    module.__dict__.update(attributes)
    sys.modules[name] = module


def install_pipeline_modules(source):
    # The original inpaint implementations import UI/config for registration.
    # Supply only that interface and import all image algorithms unchanged.
    package = source / "ballontranslator"
    for name, directory in {
        "ballontranslator": package,
        "ballontranslator.modules": package / "modules",
        "ballontranslator.modules.inpaint": package / "modules" / "inpaint",
        "ballontranslator.utils": package / "utils",
    }.items():
        register_module(name, directory)
    register_module(
        "ballontranslator.modules.base",
        BaseModule=BaseModule,
        DEFAULT_DEVICE="cpu",
        DEVICE_SELECTOR=lambda **_: {"value": "cpu"},
        TORCH_DTYPE_MAP={"fp32": torch.float32, "bf16": torch.bfloat16},
        BF16_SUPPORTED=False,
        soft_empty_cache=lambda: None,
        require_torch=lambda: torch,
    )
    register_module("ballontranslator.modules.textdetector", TextBlock=TextBlock)
    register_module(
        "ballontranslator.utils.config",
        pcfg=SimpleNamespace(
            module=SimpleNamespace(filter_mask_by_bboxes=False, check_need_inpaint=True)
        ),
    )


def load_patchmatch(models, library_dir):
    loader = ctypes.CDLL

    def load_library(name, *args, **kwargs):
        if str(name).startswith("data/libs/"):
            name = str(library_dir / Path(name).name)
        return loader(name, *args, **kwargs)

    ctypes.CDLL = load_library
    try:
        return models.PatchmatchInpainter(), "cpu"
    finally:
        ctypes.CDLL = loader


def load_model(mode, source, weights, libraries):
    install_pipeline_modules(source)
    models = importlib.import_module("ballontranslator.modules.inpaint.inpaint_default")
    if mode == "patchmatch":
        return load_patchmatch(models, libraries or source / "data" / "libs")

    checkpoint = weights / (mode + ".ckpt")
    with checkpoint.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != MODEL_SHA256[mode]:
            raise ValueError("BallonsTranslator checkpoint checksum mismatch: " + mode)
    large = mode == "lama_large_512px"
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    backend = models.LamaLarge(device=device, precision="fp32") if large else models.LamaInpainterMPE(device=device)
    lama = importlib.import_module("ballontranslator.modules.inpaint.lama")
    os.environ["TORCH_FORCE_WEIGHTS_ONLY_LOAD"] = "1"
    backend.model = lama.load_lama_mpe(
        str(checkpoint), device, use_mpe=not large, large_arch=large
    )
    return backend, device


def inpaint(backend, request):
    source = cv2.imread(request["input"], cv2.IMREAD_UNCHANGED)
    mask = cv2.imread(request["mask"], cv2.IMREAD_GRAYSCALE)
    if source is None or mask is None or source.shape[:2] != mask.shape:
        raise ValueError("Incompatible input image and mask.")
    blocks = []
    for rect in request["windows"]:
        x1, y1, x2, y2 = rect
        if mask[y1:y2, x1:x2].any():
            blocks.append(TextBlock(tuple(rect)))
    processed = backend.inpaint(source, mask.copy(), blocks) if blocks else source
    # The editor owns the allowed pixel set, including the manual brush boundary.
    processed[mask == 0] = source[mask == 0]
    if not cv2.imwrite(request["output"], processed):
        raise ValueError("Could not write the BallonsTranslator result.")


def main():
    mode, source, weights, libraries = sys.argv[1:]
    torch.set_num_threads(4)
    backend, device = load_model(
        mode, Path(source), Path(weights), Path(libraries) if libraries else None
    )
    for line in sys.stdin:
        message = json.loads(line)
        if message["type"] == "shutdown":
            return
        reply = {"id": message["id"], "ok": True}
        start = time.monotonic()
        try:
            if message["type"] == "ready":
                reply["backend"] = device
            elif message["type"] == "inpaint":
                inpaint(backend, message)
            else:
                raise ValueError("Unrecognized BallonsTranslator request.")
        except (OSError, RuntimeError, ValueError, cv2.error) as error:
            reply.update(ok=False, error=str(error))
        reply["elapsed_ms"] = round((time.monotonic() - start) * 1000)
        print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    main()
