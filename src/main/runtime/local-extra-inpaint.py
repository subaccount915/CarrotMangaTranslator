"""Run a manually provisioned local model without installing or fetching assets."""

from contextlib import redirect_stdout
import hashlib
import json
from pathlib import Path
import signal
import subprocess
import sys

import numpy as np
from PIL import Image


FLUX_PROMPT = (
    "Remove the original lettering and punctuation from this manga crop, "
    "leaving the target area blank or restoring the surrounding lines and screentone. "
    "Retain the exact composition, line positions, colors, and speech bubble outlines. Do not add text."
)
MI_GAN_SHA256 = "6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b"
ZITS_COMPONENTS = {
    "wireframe": "zits-wireframe-0717.pt",
    "edge_line": "zits-edge-line-0717.pt",
    "structure_upsample": "zits-structure-upsample-0717.pt",
    "inpaint": "zits-inpaint-0717.pt",
}


def local_file(value):
    path = Path(value)
    if not path.is_absolute() or not path.is_file():
        raise FileNotFoundError(f"Required local file not found: {value}")
    return path


def load_mi_gan(config):
    import onnxruntime as ort

    path = local_file(config["weights"])
    with path.open("rb") as model:
        if hashlib.file_digest(model, "sha256").hexdigest() != MI_GAN_SHA256:
            raise ValueError("MI-GAN requires the original migan_pipeline_v2.onnx artifact.")
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    if {i.name for i in session.get_inputs()} != {"image", "mask"} or [
        i.name for i in session.get_outputs()
    ] != ["result"]:
        raise ValueError("Unsupported MI-GAN model I/O.")

    def generate(source, erase, _folder, _max_pixels):
        image = np.ascontiguousarray(np.asarray(source.convert("RGB")).transpose(2, 0, 1)[None])
        # This graph uses 255 for keep and 0 for fill, opposite Carrot's mask.
        mask = np.ascontiguousarray((255 - np.asarray(erase))[None, None])
        output, = session.run(["result"], {"image": image, "mask": mask})
        if output.dtype != np.uint8 or output.shape != image.shape:
            raise ValueError("MI-GAN returned an invalid result.")
        return Image.fromarray(output[0].transpose(1, 2, 0))

    return "onnx-cpu", generate


def load_zits(config):
    import torch
    from iopaint.model.zits import ZITS
    from iopaint.schema import HDStrategy, InpaintRequest

    root = Path(config["weights"])
    assets = {key: local_file(root / filename) for key, filename in ZITS_COMPONENTS.items()}
    device = config.get("device", "cpu")
    if device == "mps" and not torch.backends.mps.is_available():
        raise RuntimeError("ZITS MPS is unavailable. Use device=cpu in runtime.json.")

    class OfflineZits(ZITS):
        def init_model(self, device, **kwargs):
            if device.type != requested_device:
                raise RuntimeError("IOPaint changed the requested ZITS device; select CPU explicitly.")
            # Do not invoke the upstream URL/cache loader, which can fetch missing files.
            for key, path in assets.items():
                setattr(self, key, torch.jit.load(str(path), map_location=device).eval())

    requested_device = device
    renderer = OfflineZits(torch.device(requested_device))
    request = InpaintRequest(hd_strategy=HDStrategy.ORIGINAL, zits_wireframe=True)

    def generate(source, erase, _folder, max_pixels):
        source, erase = resize_pair(source, erase, max_pixels)
        rgb = np.asarray(source.convert("RGB")).copy()
        mask = np.asarray(erase).copy()
        out = renderer(rgb, mask, request)
        if out.shape != rgb.shape:
            raise ValueError("ZITS returned an invalid result.")
        return Image.fromarray(np.ascontiguousarray(np.clip(out[..., ::-1], 0, 255), dtype=np.uint8))

    return f"torch-{device}", generate


def resize_pair(source, mask, max_pixels):
    width, height = source.size
    scale = min(1.0, 768 / max(width, height), (max_pixels / (width * height)) ** 0.5)
    if scale == 1:
        return source, mask
    target = (max(1, int(width * scale)), max(1, int(height * scale)))
    # BOX plus threshold preserves small glyphs when shrinking.
    new_mask = mask.resize(target, Image.Resampling.BOX).point(lambda v: 255 if v else 0)
    return source.resize(target, Image.Resampling.LANCZOS), new_mask


def run_flux_process(command, folder):
    timed_out = False
    with subprocess.Popen(
        command, cwd=folder, stdin=subprocess.DEVNULL, stdout=sys.stderr, stderr=sys.stderr
    ) as process:
        def terminate(_signal, _frame):
            raise SystemExit(1)

        previous = signal.signal(signal.SIGTERM, terminate)
        try:
            try:
                code = process.wait(timeout=25 * 60)
            except subprocess.TimeoutExpired:
                timed_out = True
        finally:
            signal.signal(signal.SIGTERM, previous)
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
        if timed_out:
            raise TimeoutError("FLUX.3 sd-cli timed out.")
        if code:
            raise RuntimeError(f"FLUX.3 sd-cli exited with code {code}.")


def load_flux3(config):
    executable = local_file(config["executable"])
    diffuser = local_file(config["diffusionModel"])
    encoder = local_file(config["textEncoder"])
    vae = local_file(config["vae"])

    def generate(source, erase, folder, max_pixels):
        source, erase = resize_pair(source, erase, max_pixels)
        width, height = source.size
        size = (max(64, ((width + 15) // 16) * 16), max(64, ((height + 15) // 16) * 16))
        # Add right/bottom edge padding without moving coordinates; remove it after editing.
        rgb = np.asarray(source.convert("RGB"))
        padded = np.pad(rgb, ((0, size[1] - height), (0, size[0] - width), (0, 0)), mode="edge")
        reference = folder / "flux3-reference.png"
        edited_path = folder / "flux3-generated.png"
        edited_path.unlink(missing_ok=True)
        Image.fromarray(padded).save(reference)
        run_flux_process([
            str(executable),
            "--diffusion-model", str(diffuser),
            "--llm", str(encoder),
            "--vae", str(vae),
            "-r", str(reference),
            "-p", FLUX_PROMPT,
            "--width", str(size[0]),
            "--height", str(size[1]),
            "--seed", "6107",
            "--cfg-scale", "1.0",
            "--sampling-method", "euler",
            "--steps", "16",
            "-o", str(edited_path),
        ], folder)
        with Image.open(edited_path) as edited:
            if edited.size != size:
                raise ValueError("FLUX.3 returned unexpected image dimensions.")
            return edited.convert("RGB").crop((0, 0, width, height))

    return "sd-cli-metal-configured", generate


LOADERS = {"mi-gan": load_mi_gan, "zits": load_zits, "flux3-image-klein": load_flux3}


def crop_with_context(box, extent):
    x1, y1, x2, y2 = box
    width, height = extent
    return max(0, x1 - 80), max(0, y1 - 80), min(width, x2 + 80), min(height, y2 + 80)


def inpaint(generate, request):
    with Image.open(request["input"]) as file:
        source = file.convert("RGBA")
    with Image.open(request["mask"]) as file:
        mask = file.convert("L").point(lambda v: 255 if v else 0)
    if source.size != mask.size:
        raise ValueError("Input and removal mask dimensions differ.")
    output = source.copy()
    if mask.getbbox():
        remaining = mask.copy()
        windows = list(request.get("windows") or [])
        windows.append((0, 0, *source.size))  # Process any mask pixels outside the supplied windows.
        folder = Path(request["output"]).parent
        max_pixels = min(768 * 768, max(4096, int(request.get("maxPixels") or 768 * 768)))
        for bounds in windows:
            left, top, right, bottom = bounds
            width, height = source.size
            left, top = max(0, left), max(0, top)
            right, bottom = min(width, right), min(height, bottom)
            if left >= right or top >= bottom:
                continue
            inside = remaining.crop((left, top, right, bottom))
            changed = inside.getbbox()
            if not changed:
                continue
            x1, y1, x2, y2 = changed
            bbox = crop_with_context((x1 + left, y1 + top, x2 + left, y2 + top), source.size)
            crop = source.crop(bbox)
            erase = Image.new("L", crop.size)
            erase.paste(inside.crop(changed), (left + x1 - bbox[0], top + y1 - bbox[1]))
            predicted = generate(crop, erase, folder, max_pixels)
            if predicted.size != crop.size:
                predicted = predicted.resize(crop.size, Image.Resampling.LANCZOS)
            rgba = predicted.convert("RGBA")
            rgba.putalpha(crop.getchannel("A"))
            output.paste(rgba, bbox[:2], erase)
            remaining.paste(0, (left, top, right, bottom))
            if not remaining.getbbox():
                break
    output.save(request["output"])


def main(path, model):
    config = json.loads(Path(path).read_text(encoding="utf-8"))
    if config.get("model") != model or model not in LOADERS:
        raise ValueError("Runtime configuration does not match the selected model.")
    backend, generate = None, None
    for line in sys.stdin:
        request = json.loads(line)
        reply = {"id": request.get("id"), "ok": True}
        try:
            if request["type"] == "shutdown":
                return
            with redirect_stdout(sys.stderr):
                if request["type"] == "ready":
                    if generate is None:
                        backend, generate = LOADERS[model](config)
                    reply["backend"] = backend
                elif request["type"] == "inpaint" and generate is not None:
                    inpaint(generate, request)
                else:
                    raise ValueError("Unsupported local inpainting worker request.")
        except Exception as error:
            reply.update(ok=False, error=str(error))
        print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
