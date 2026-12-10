"""Export the locally evaluated Koharu HighRes 1152 artifact.

Requires rfdetr==1.7.0, torch, safetensors and onnx in an isolated environment.
The source checkpoint is the pinned mayocream/koharu-layout-highres revision.
"""

import argparse
import hashlib
from importlib.metadata import version
from pathlib import Path

import onnx
import torch
from rfdetr import RFDETRSeg2XLarge
from rfdetr.models.weights import interpolate_position_embeddings
from safetensors.torch import load_file

SOURCE_SHA256 = "03de2f77281974f5084cdd8652ace2b55dc15ac0378aed66654e62537cdda255"
OUTPUT_SHA256 = "31b8c02da0c648c5ede0e2a1ac789ac059a492a7b6d17da4bfc101746c2ff64a"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if version("rfdetr") != "1.7.0":
        raise RuntimeError("The evaluated export requires rfdetr==1.7.0")
    if sha256(args.weights) != SOURCE_SHA256:
        raise ValueError("Source checkpoint SHA-256 does not match the pinned model")
    if args.output.exists() or args.output.is_symlink():
        raise FileExistsError(args.output)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    torch.set_num_threads(4)
    torch.set_num_interop_threads(1)
    torch.manual_seed(0)
    model = RFDETRSeg2XLarge(
        pretrain_weights=None, resolution=1152, num_select=160,
        num_classes=4, device="cpu",
    )
    state = load_file(str(args.weights), device="cpu")
    interpolate_position_embeddings(state, 96)
    model.model.model.load_state_dict(state, strict=True)
    del state
    network = model.model.model.eval()
    network.export()
    dummy = torch.zeros((1, 3, 1152, 1152), dtype=torch.float32)
    with torch.inference_mode():
        torch.onnx.export(
            network, (dummy,), str(args.output), export_params=True,
            opset_version=17, do_constant_folding=True, input_names=["input"],
            output_names=["dets", "labels", "masks"], dynamo=False,
        )
    onnx.checker.check_model(onnx.load(str(args.output)))
    actual = sha256(args.output)
    print(f"{actual}  {args.output}")
    if actual != OUTPUT_SHA256:
        raise RuntimeError("Export differs from the evaluated artifact; retain it for inspection and do not install")


if __name__ == "__main__":
    main()
