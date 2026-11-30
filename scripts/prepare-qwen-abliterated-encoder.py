"""Prepare the Huihui Qwen2.5-VL encoder for an existing MLX Qwen-Edit model.

Run with the Qwen runtime's Python and pass its root directory. The source
snapshot is pinned and verified; the original model is never modified.
"""

import hashlib
import json
import os
from pathlib import Path
import sys

import mlx.core as mx
from huggingface_hub import snapshot_download
from safetensors import safe_open

REPO = "huihui-ai/Qwen2.5-VL-7B-Instruct-abliterated"
REVISION = "fa935a7958b3669b194c7ba4d1cfcebbe222641d"
SOURCE_HASHES = {
    "model-00001-of-00004.safetensors": "f0e50bc0335e3df461a6074427f515d1a72a382baa4db543f750458dbb08784e",
    "model-00002-of-00004.safetensors": "1868c4a49b6efdfe5bc013caad8c011ba5c792c1b42f8299dd40f4d0bf88d9d1",
    "model-00003-of-00004.safetensors": "95b14c72ecc9ad756e370adf0b0fd4bb93ffc00b9903db594c7d693c82fa7dbd",
    "model-00004-of-00004.safetensors": "77aa50ed00c662b9e8d211cdd240d3383398f471fc12d1ca4a0473506831ae2a",
}


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(8 * 1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def convert(root):
    models = root / "models"
    base = models / "qwen-image-edit-2511-4bit"
    source = models / "qwen25vl-abliterated-source"
    target = models / "qwen-image-edit-2511-abliterated-4bit"
    stage = models / "qwen-image-edit-2511-abliterated-4bit.staging"
    if target.exists() or stage.exists():
        raise FileExistsError(f"Output or staging directory already exists: {target}")
    snapshot_download(
        repo_id=REPO, revision=REVISION,
        allow_patterns=["model-*.safetensors", "model.safetensors.index.json"],
        local_dir=source,
    )
    for name, expected in SOURCE_HASHES.items():
        if digest(source / name) != expected:
            raise ValueError(f"Source checksum mismatch: {name}")

    original_dir = base / "text_encoder"
    index = json.loads((original_dir / "model.safetensors.index.json").read_text())
    old_map = index["weight_map"]
    source_index = json.loads((source / "model.safetensors.index.json").read_text())["weight_map"]
    source_weights = {}
    for filename in SOURCE_HASHES:
        source_weights.update(mx.load(str(source / filename)))
    stage.mkdir()
    output = stage / "text_encoder"
    output.mkdir()
    changed = 0
    for name in sorted(set(old_map.values())):
        old_path = original_dir / name
        old = mx.load(str(old_path))
        with safe_open(old_path, framework="numpy") as reader:
            metadata = reader.metadata()
        replacement = {}
        for key, value in old.items():
            if key.startswith("encoder.visual.") or key.endswith("rotary_emb.inv_freq"):
                replacement[key] = value
                continue
            if key.endswith((".scales", ".biases")):
                continue
            if not key.startswith("encoder."):
                raise ValueError(f"Unexpected encoder tensor: {key}")
            source_key = "model." + key[len("encoder."):]
            if source_key not in source_index:
                raise ValueError(f"Source tensor missing: {source_key}")
            tensor = source_weights[source_key]
            prefix = key.removesuffix(".weight")
            if key.endswith(".weight") and f"{prefix}.scales" in old_map:
                quantized, scales, biases = mx.quantize(tensor, group_size=64, bits=4)
                replacement.update({key: quantized, f"{prefix}.scales": scales, f"{prefix}.biases": biases})
            else:
                replacement[key] = tensor
            changed += 1
        if set(replacement) != set(old):
            raise ValueError(f"Tensor inventory mismatch in {name}")
        for key in old:
            if old[key].shape != replacement[key].shape or old[key].dtype != replacement[key].dtype:
                raise ValueError(f"Tensor shape or dtype mismatch: {key}")
        mx.eval(*replacement.values())
        mx.save_safetensors(str(output / name), replacement, metadata=metadata)
        print(f"Converted {name}", flush=True)
        del old, replacement
        mx.clear_cache()
    if changed != 338:
        raise ValueError(f"Unexpected number of language tensors: {changed}")
    (output / "model.safetensors.index.json").write_text(json.dumps(index, indent=2) + "\n")
    for component in ("vae", "transformer", "tokenizer"):
        os.symlink(os.path.relpath(base / component, stage), stage / component, target_is_directory=True)
    manifest = {
        "source": REPO, "revision": REVISION, "source_sha256": SOURCE_HASHES,
        "base": str(base), "language_tensors": changed,
        "text_encoder_sha256": {name: digest(output / name) for name in sorted(set(old_map.values()))},
    }
    (stage / "abliterated-encoder-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    stage.rename(target)
    print(f"Prepared {target}", flush=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: prepare-qwen-abliterated-encoder.py <Qwen runtime root>")
    convert(Path(sys.argv[1]).resolve())
