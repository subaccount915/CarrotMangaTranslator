"""Pinned, lazily loaded crop recognizers for the extra-regions OCR pipeline.

Model repositories and revisions are explicit. A requested GPU must exist;
no recognizer is silently substituted. Downloads stay inside cache_dir.
"""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re
import shutil
import zipfile

PINS = {
    "manga_ocr": ("kha-white/manga-ocr-base", "aa6573bd10b0d446cbf622e29c3e084914df9741"),
    "hayai_ocr_v2": ("JustANormalTinkerer/hayai-ocr-v2", "4a4ce477c9a8841f208b94e1d9ed5c0938965e05"),
    "paddleocr_vl_manga": ("jzhang533/PaddleOCR-VL-For-Manga", "1e8aa5f1dd90cc86fe9137c9c0b26ebde613cfe8"),
    "ppv6_onnx": ("PaddlePaddle/PP-OCRv6_medium_rec_onnx", "50c7eacafc52fa7bcf4194e8cd08e46f8558504b"),
    "mit48px": ("dreMaz/mit_models", "a80f1d534b6e4b296967bc751107cc42eb17c900"),
    "mit48px_ctc": ("dreMaz/mit_models", "a80f1d534b6e4b296967bc751107cc42eb17c900"),
}
MIT_ARCHIVES = {
    "mit48px": ("ocr48px.zip", "c9e09b46510e78563ca0a645aba1bad5e81d90e4f2b9f94c23810c9cdce72aa8", "ocr48px/ocr_ar_48px.ckpt", "ocr48px/alphabet-all-v7.txt", "29daa46d080818bb4ab239a518a88338cbccff8f901bef8c9db191a7cb97671d"),
    "mit48px_ctc": ("ocr-ctc.zip", "fc61c52f7a811bc72c54f6be85df814c6b60f63585175db27cb94a08e0c30101", "ocr-ctc.ckpt", "alphabet-all-v5.txt", "8b0837a24da5fde96c23ca47bb7abd590cd5b185c307e348c6e0b7238178ed89"),
}


def _verify(path, expected):
    with open(path, "rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != expected:
        raise ValueError(f"OCR asset checksum mismatch: {path}")


def _snapshot(engine, root, patterns=None):
    from huggingface_hub import snapshot_download
    repo, revision = PINS[engine]
    return Path(snapshot_download(repo, revision=revision, cache_dir=str(root / "hub"), allow_patterns=patterns))


def _torch_device(requested):
    import torch
    if requested == "cpu":
        return "cpu"
    if requested not in ("gpu", "cuda", "mps"):
        raise ValueError(f"Unsupported OCR device: {requested}")
    if requested in ("gpu", "cuda") and torch.cuda.is_available():
        return "cuda"
    if requested in ("gpu", "mps") and torch.backends.mps.is_available():
        return "mps"
    raise RuntimeError(f"Requested OCR GPU is unavailable: {requested}")


def load_recognizer(engine, device, cache_dir):
    """Return a callable accepting a PIL RGB crop, with .identity metadata."""
    if engine not in PINS:
        raise ValueError(f"Unknown ML OCR engine: {engine}")
    root = Path(cache_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    # Remote model modules are cached next to weights, never on the internal disk.
    os.environ.setdefault("HF_MODULES_CACHE", str(root / "modules"))
    factories = {
        "manga_ocr": _manga,
        "hayai_ocr_v2": _hayai,
        "paddleocr_vl_manga": _paddle_vl,
        "ppv6_onnx": _ppv6,
        "mit48px": _mit,
        "mit48px_ctc": _mit,
    }
    recognizer = factories[engine](engine, device, root)
    recognizer.identity = {"engine": engine, "repository": PINS[engine][0], "revision": PINS[engine][1], "requestedDevice": device, "actualDevice": recognizer.device, "lineOnly": engine in ("mit48px", "mit48px_ctc", "ppv6_onnx")}
    return recognizer


def _manga(engine, requested, root):
    import torch
    import jaconv
    from transformers import AutoImageProcessor, AutoTokenizer, VisionEncoderDecoderModel
    path = _snapshot(engine, root, ["*.json", "*.txt", "pytorch_model.bin"])
    device = _torch_device(requested)
    processor = AutoImageProcessor.from_pretrained(path, use_fast=False, local_files_only=True)
    tokenizer = AutoTokenizer.from_pretrained(path, local_files_only=True)
    model = VisionEncoderDecoderModel.from_pretrained(path, local_files_only=True).to(device).eval()

    def recognize(image):
        pixels = processor(image.convert("RGB"), return_tensors="pt").pixel_values.to(device)
        with torch.inference_mode():
            result = model.generate(pixels)[0]
        text = tokenizer.decode(result, skip_special_tokens=True)
        text = "".join(text.split()).replace("…", "...")
        text = re.sub(r"[・.]{2,}", lambda match: "." * len(match.group()), text)
        return jaconv.h2z(text, ascii=True, digit=True)
    recognize.device = device
    return recognize


def _hayai(engine, requested, root):
    import torch
    from huggingface_hub import hf_hub_download
    from transformers import AutoImageProcessor, AutoModel, PreTrainedTokenizerFast
    path = _snapshot(engine, root, ["*.json", "*.py", "*.safetensors"])
    processor_file = hf_hub_download("google/siglip2-base-patch16-naflex", "preprocessor_config.json", revision="b53b807d3a2d5e2b3911292f2d69e5341cdc064c", cache_dir=str(root / "hub"))
    _verify(processor_file, "1125703e5446d5b6ff4d5893a33bac128cdd21dc12e3dad2469a648fb0ae3bf7")
    processor_dir = root / "hayai-processor"
    processor_dir.mkdir(exist_ok=True)
    shutil.copyfile(processor_file, processor_dir / "preprocessor_config.json")
    device = _torch_device(requested)
    dtype = {"cpu": torch.float32, "cuda": torch.bfloat16, "mps": torch.float16}[device]
    processor = AutoImageProcessor.from_pretrained(processor_dir, local_files_only=True)
    tokenizer = PreTrainedTokenizerFast.from_pretrained(path, local_files_only=True)
    model = AutoModel.from_pretrained(path, trust_remote_code=True, local_files_only=True, dtype=dtype).to(device).eval()

    def recognize_one(image):
        inputs = processor(images=[image.convert("RGB")], max_num_patches=256, return_tensors="pt")
        inputs = {key: value.to(device) if isinstance(value, torch.Tensor) else value for key, value in inputs.items()}
        with torch.inference_mode():
            output = model.generate(**inputs, tokenizer=tokenizer, max_new_tokens=128, num_beams=4, repetition_penalty=1.0)
        if isinstance(output, str):
            return output.strip()
        if isinstance(output[0], str):
            return output[0].strip()
        return tokenizer.decode(output[0], skip_special_tokens=True).strip()
    def recognize(image):
        from dense_horizontal_ocr import dense_horizontal_crops
        pieces = dense_horizontal_crops(image)
        if not pieces:
            return recognize_one(image)
        return "\n".join(recognize_one(piece) for piece in pieces)

    recognize.device = device
    return recognize


def _paddle_vl(engine, requested, root):
    import inspect
    import torch
    import numpy as np
    import cv2
    from transformers import AutoProcessor, PaddleOCRVLForConditionalGeneration
    path = _snapshot(engine, root, ["*.json", "*.py", "*.safetensors", "*.model", "*.jinja"])
    device = _torch_device(requested)
    model = PaddleOCRVLForConditionalGeneration.from_pretrained(path, local_files_only=True, tie_word_embeddings=False, dtype=torch.float16 if device == "cuda" else torch.float32).to(device).eval()
    model.model.visual.vision_model.embeddings.interpolation_align_corners = False
    processor = AutoProcessor.from_pretrained(path, local_files_only=True, trust_remote_code=True, use_fast=True, add_prefix_space=None)
    if model.generation_config.pad_token_id is None:
        model.generation_config.pad_token_id = processor.tokenizer.eos_token_id

    def recognize(image):
        image = np.asarray(image.convert("RGB"))
        height, width = image.shape[:2]
        scale = min(1.0, 1024.0 / max(height, width))
        if scale < 1:
            image = cv2.resize(image, (round(width * scale), round(height * scale)), interpolation=cv2.INTER_AREA)
        messages = [{"role": "user", "content": [{"type": "image", "image": image}, {"type": "text", "text": "OCR:"}]}]
        text = processor.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        inputs = processor(text=[text], images=[image], return_tensors="pt")
        inputs = {key: value.to(device) if isinstance(value, torch.Tensor) else value for key, value in inputs.items()}
        if "mm_token_type_ids" in inspect.signature(model.forward).parameters:
            inputs["mm_token_type_ids"] = (inputs["input_ids"] == model.config.image_token_id).long()
        with torch.inference_mode():
            result = model.generate(**inputs, max_new_tokens=512, do_sample=False, use_cache=True)
        return processor.batch_decode(result[:, inputs["input_ids"].shape[1]:], skip_special_tokens=True)[0].strip()
    recognize.device = device
    return recognize


def _mit_assets(engine, root):
    from huggingface_hub import hf_hub_download
    archive_name, archive_hash, model_name, dictionary_name, model_hash = MIT_ARCHIVES[engine]
    repo, revision = PINS[engine]
    archive = hf_hub_download(repo, archive_name, revision=revision, cache_dir=str(root / "hub"))
    _verify(archive, archive_hash)
    directory = root / engine
    directory.mkdir(exist_ok=True)
    paths = []
    # Extract only the two named entries; archive paths never control destinations.
    with zipfile.ZipFile(archive) as source:
        for name in (model_name, dictionary_name):
            target = directory / Path(name).name
            with source.open(name) as member:
                member_hash = hashlib.file_digest(member, "sha256").hexdigest()
            if target.exists():
                _verify(target, member_hash)
            else:
                temporary = target.with_suffix(target.suffix + ".tmp")
                with source.open(name) as src, temporary.open("wb") as dest:
                    shutil.copyfileobj(src, dest)
                temporary.replace(target)
            paths.append(target)
    _verify(paths[0], model_hash)
    return paths


def _line_image(image, height=48):
    """Line recognizers consume rectified lines; tall single lines rotate CCW."""
    import cv2
    import numpy as np
    data = np.asarray(image.convert("RGB"))
    if data.shape[0] > data.shape[1] * 1.5:
        data = np.ascontiguousarray(np.rot90(data))
    width = max(1, min(8100, round(data.shape[1] * height / data.shape[0])))
    return cv2.resize(data, (width, height), interpolation=cv2.INTER_LINEAR)


class _TextResult:
    def __init__(self):
        self.text = []

    def update_font_colors(self, *_args):
        pass


def _mit(engine, requested, root):
    from extra_ocr_vendor.mit48px import Model48pxOCR
    from extra_ocr_vendor.mit48px_ctc import OCR48pxCTC
    model_path, dictionary_path = _mit_assets(engine, root)
    device = _torch_device(requested)
    cls = Model48pxOCR if engine == "mit48px" else OCR48pxCTC
    model = cls(str(model_path), device=device, dictionary_path=str(dictionary_path))

    def recognize(image):
        result = _TextResult()
        model([result], [_line_image(image)], [0], chunk_size=1)
        return "\n".join(result.text)
    recognize.device = device
    return recognize


def _ppv6(engine, requested, root):
    from argparse import Namespace
    import numpy as np
    import onnxruntime
    import yaml
    from extra_ocr_vendor.onnxocr import TextRecognizer
    path = _snapshot(engine, root, ["inference.onnx", "inference.yml"])
    _verify(path / "inference.onnx", "9c09abf0957f7968c7586464b7397b84ad2387a0497a351af40e9acc71b673ba")
    directory = root / engine
    directory.mkdir(exist_ok=True)
    dictionary_path = directory / "characters.txt"
    with (path / "inference.yml").open(encoding="utf-8") as source:
        dictionary = yaml.safe_load(source)["PostProcess"]["character_dict"]
    dictionary_path.write_text("\n".join("" if value is None else str(value) for value in dictionary), encoding="utf-8")
    device = "cpu" if requested == "cpu" else _torch_device(requested)
    provider = {"cpu": "CPUExecutionProvider", "cuda": "CUDAExecutionProvider", "mps": "CoreMLExecutionProvider"}[device]
    if provider not in onnxruntime.get_available_providers():
        raise RuntimeError(f"Requested ONNX provider unavailable: {provider}")
    model = TextRecognizer(Namespace(rec_algorithm="SVTR_LCNet", rec_model_dir=str(path / "inference.onnx"), rec_image_shape="3, 48, 320", rec_batch_num=1, max_text_length=25, rec_char_dict_path=str(dictionary_path), use_space_char=True, device=device, drop_score=0.5))

    def recognize(image):
        # Paddle's recognizer expects BGR; its upstream line crop rotates tall text.
        data = _line_image(image)[:, :, ::-1].copy()
        result = model([data])
        return str(result[0][0])
    recognize.device = device
    return recognize
