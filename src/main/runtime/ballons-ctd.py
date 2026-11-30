"""Run the installed BallonsTranslator CTD segmentation on original pages."""

import hashlib
import importlib
import json
import os
from pathlib import Path
import sys
from types import ModuleType


CTD_MODEL = "comictextdetector.pt.onnx"
CTD_SHA256 = "1a86ace74961413cbd650002e7bb4dcec4980ffa21b2f19b86933372071d718f"


def load_detector(source, weights, dependencies):
    if dependencies:
        sys.path.insert(0, dependencies)
    os.environ.setdefault("QT_API", "pyside6")

    import cv2
    import torch

    torch.set_num_threads(4)
    cv2.setNumThreads(4)
    checkpoint = weights / CTD_MODEL
    with checkpoint.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != CTD_SHA256:
            raise ValueError("Ballons CTD checkpoint checksum mismatch.")

    package = source / "ballontranslator"
    for name, directory in {
        "ballontranslator": package,
        "ballontranslator.utils": package / "utils",
        "ballontranslator.modules": package / "modules",
        "ballontranslator.modules.textdetector": package / "modules" / "textdetector",
    }.items():
        module = ModuleType(name)
        module.__path__ = [str(directory)]
        sys.modules[name] = module
    ctd = importlib.import_module("ballontranslator.modules.textdetector.ctd")
    return ctd.CTDModel(str(checkpoint), detect_size=1280, device="cpu"), cv2


def detect(detector, cv2, request):
    image = cv2.imread(request["input"], cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Could not decode the CTD input image.")
    raw, mask, blocks = detector(image)
    if mask.shape != image.shape[:2]:
        raise ValueError("CTD returned an incorrectly sized mask.")
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7), (3, 3))
    refined = cv2.dilate(mask, kernel)
    output = refined
    if request.get("recoverUndetected"):
        from ballontranslator.modules.textdetector.ctd.textmask import refine_undetected_mask

        recovered = refine_undetected_mask(image, raw, mask, blocks)
        # Blue preserves the normal CTD mask. Green includes detector recovery.
        output = cv2.merge((refined, cv2.dilate(recovered, kernel), refined))
    if not cv2.imwrite(request["output"], output):
        raise ValueError("Could not write the CTD mask.")
    if request.get("includeRegions"):
        return [list(map(int, block.xyxy)) for block in blocks]


def main():
    source, weights, dependencies = sys.argv[1:]
    detector, cv2 = load_detector(Path(source), Path(weights), dependencies)
    for line in sys.stdin:
        request = json.loads(line)
        if request["type"] == "shutdown":
            return
        reply = {"id": request["id"], "ok": True}
        try:
            if request["type"] != "detect":
                raise ValueError("Unknown CTD worker request.")
            regions = detect(detector, cv2, request)
            if regions is not None:
                reply["regions"] = regions
        except (OSError, RuntimeError, ValueError, cv2.error) as error:
            reply.update(ok=False, error=str(error))
        print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    main()
