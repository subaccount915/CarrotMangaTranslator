"""Run masked Qwen-Image-Edit-2511 with a local MLX checkpoint."""

from contextlib import redirect_stdout
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image

from mflux.python_runtime import load_generation_model


PROMPT = (
    "Remove all original Japanese lettering and punctuation from the masked areas of this manga page. "
    "Fill those areas with clean background matching the surrounding paper, screentones, colors, and artwork. "
    "Preserve the original lines and speech balloon boundaries. Leave speech balloons empty."
)


def load_model(root, variant):
    models = root / "models"
    adapter = models / "lightning" / "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors"
    if variant not in ("standard", "abliterated"):
        raise ValueError("Unknown Qwen model variant.")
    model_path = models / ("qwen-image-edit-2511-abliterated-4bit" if variant == "abliterated" else "qwen-image-edit-2511-4bit")
    if variant == "abliterated":
        manifest_path = model_path / "abliterated-encoder-manifest.json"
        if not manifest_path.is_file():
            raise FileNotFoundError(
                "Qwen 검열 제거 이미지 모델이 준비되지 않았습니다. "
                "prepare-qwen-abliterated-encoder.py로 모델을 준비해 주세요."
            )
        manifest = json.loads(manifest_path.read_text())
        if (manifest.get("source") != "huihui-ai/Qwen2.5-VL-7B-Instruct-abliterated"
                or manifest.get("revision") != "fa935a7958b3669b194c7ba4d1cfcebbe222641d"
                or manifest.get("language_tensors") != 338):
            raise ValueError("Qwen 검열 제거 이미지 모델 정보가 올바르지 않습니다.")
    model = load_generation_model(
        model="AbstractFramework/qwen-image-edit-2511-4bit",
        model_path=str(model_path),
        image_count=1,
        has_mask=True,
        has_lora=True,
        lora_paths=[str(adapter)],
        lora_scales=[1.0],
    )
    if model.plan.capability_id != "qwen.inpaint" or model.model.bits != 4:
        raise ValueError("Qwen runtime did not load the masked MLX 4-bit model.")
    return model


def latent_mask(mask, width, height):
    cells_x, cells_y = width // 8, height // 8
    binary = np.asarray(mask) > 0
    integral = np.pad(binary, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    x = np.arange(cells_x + 1) * mask.width // cells_x
    y = np.arange(cells_y + 1) * mask.height // cells_y
    top = integral[y[:-1, None], x[1:]] - integral[y[:-1, None], x[:-1]]
    bottom = integral[y[1:, None], x[1:]] - integral[y[1:, None], x[:-1]]
    # Any source mask pixel keeps its latent cell editable, including small punctuation.
    return Image.fromarray(((bottom > top) * 255).astype(np.uint8))


def inpaint(model, request):
    with Image.open(request["input"]) as source_file, Image.open(request["mask"]) as mask_file:
        source = source_file.convert("RGBA")
        mask = mask_file.convert("L").point(lambda value: 255 if value else 0)
    if source.size != mask.size:
        raise ValueError("Qwen image and mask dimensions differ.")
    if not mask.getbbox():
        source.save(request["output"])
        return
    scale = 1024 / max(source.size)
    width, height = (max(16, round(length * scale / 16) * 16) for length in source.size)
    mask_path = Path(request["mask"]).with_name("qwen-latent-mask.png")
    latent_mask(mask, width, height).save(mask_path)
    edited = model.generate_output(
        seed=6107,
        prompt=PROMPT,
        image_paths=[request["input"]],
        mask_path=str(mask_path),
        width=width,
        height=height,
        num_inference_steps=4,
        guidance=1.0,
        scheduler="flow_match_euler_discrete",
        canvas_policy="exact-resize",
    ).artifact.image
    if edited.size != (width, height):
        raise ValueError("Qwen returned unexpected image dimensions.")
    generated = edited.convert("RGB").resize(source.size, Image.Resampling.BICUBIC).convert("RGBA")
    Image.composite(generated, source, mask).save(request["output"])


def main(root, variant):
    model = None
    for line in sys.stdin:
        request = json.loads(line)
        reply = {"id": request.get("id"), "ok": True}
        try:
            if request["type"] == "shutdown":
                return
            with redirect_stdout(sys.stderr):
                if request["type"] == "ready":
                    if model is None:
                        model = load_model(root, variant)
                elif request["type"] == "inpaint" and model is not None:
                    inpaint(model, request)
                else:
                    raise ValueError("Unsupported Qwen worker request.")
        except Exception as error:
            reply.update(ok=False, error=str(error))
        print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "standard")
