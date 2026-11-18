#!/usr/bin/env python3
"""Benchmark existing production OCR recognizers on the fixed comparison crops.

Hayai uses production load_runtime / recognize_batch, with the comparison's
white-16 padding and batch size 1. Paddle uses its production detection +
recognition + candidate filtering on each fixed block crop (not pure recognition).
Run each engine using its own application Python runtime.
"""
import argparse
import hashlib
import importlib.util
import importlib.metadata
import json
import os
from pathlib import Path
import shutil
import sys
import time
import traceback
from types import SimpleNamespace

REPO = Path(__file__).resolve().parents[1]
PADDLE_PINS = {
    'PP-OCRv6_medium_det': ('8e0f56fb2ef86b461d99cfc7ac5c137738985f61', '85218d2e3d98f5a21c58b4220627be923a97aee5db3cc71f39536ab31ac53960'),
    'PP-OCRv6_medium_rec': ('e5a92bcbc5cc1b494628e458d267778f0704fd7c', '1b01c79a914587933f615569e75de54f2e638ebb5d3f3b3c1b38c24ede8c7319'),
}


def load_production(name):
    path = REPO / 'src/main/runtime' / name
    sys.path.insert(0, str(path.parent))
    spec = importlib.util.spec_from_file_location('benchmark_production', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def configure_cache(cache):
    os.environ['HF_HOME'] = str(cache / 'hf-home')
    os.environ['HF_HUB_CACHE'] = str(cache / 'hub')
    os.environ['HF_MODULES_CACHE'] = str(cache / 'modules')
    os.environ['HF_HUB_DISABLE_XET'] = '1'
    os.environ['PADDLE_PDX_CACHE_HOME'] = str(cache / 'paddlex')
    os.environ['PADDLE_PDX_MODEL_SOURCE'] = 'huggingface'
    os.environ['PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK'] = 'True'
    os.environ['PADDLE_PDX_ENABLE_MKLDNN_BYDEFAULT'] = '0'


def prepare_paddle(cache):
    from huggingface_hub import snapshot_download
    for name, (revision, checksum) in PADDLE_PINS.items():
        source = Path(snapshot_download('PaddlePaddle/' + name, revision=revision, cache_dir=str(cache / 'hub'), allow_patterns=['inference.json', 'inference.pdiparams', 'inference.yml']))
        with (source / 'inference.pdiparams').open('rb') as stream:
            actual = hashlib.file_digest(stream, 'sha256').hexdigest()
        if actual != checksum:
            raise ValueError(f'Pinned Paddle weights mismatch: {name}')
        target = cache / 'paddlex/official_models' / name
        target.mkdir(parents=True, exist_ok=True)
        for filename in ('inference.json', 'inference.pdiparams', 'inference.yml'):
            destination = target / filename
            if not destination.exists():
                shutil.copyfile(source / filename, destination)
        print(json.dumps({'prepared': name, 'revision': revision}), flush=True)


def prepare_hayai(cache):
    from huggingface_hub import snapshot_download
    production = load_production('hayai-bboxes.py')
    for repo, revision, files in [(production.MODEL_ID, production.MODEL_REVISION, production.MODEL_FILES), (production.PROCESSOR_ID, production.PROCESSOR_REVISION, production.PROCESSOR_FILES)]:
        source = Path(snapshot_download(repo, revision=revision, cache_dir=str(cache / 'hub'), allow_patterns=list(files)))
        production.verify_snapshot(source, files, repo)
        print(json.dumps({'prepared': repo, 'revision': revision}), flush=True)


def initialize(engine, cache, output):
    if engine == 'hayai':
        from PIL import Image
        production = load_production('hayai-bboxes.py')
        model, tokenizer, processor, device = production.load_runtime(SimpleNamespace(device='cpu'))
        def recognize(crop, index):
            with Image.open(crop) as image:
                text = production.recognize_batch(model, tokenizer, processor, device, [image.convert('RGB')], max_new_tokens=128, max_num_patches=256)[0]
            return production.normalize_text(text)
        return recognize, lambda: None, {'model': production.MODEL_ID, 'revision': production.MODEL_REVISION, 'beam': 1, 'batchSize': 1, 'mode': 'production recognizer on fixed padded block crops; not unchanged page pipeline'}
    production = load_production('paddleocr-bboxes.py')
    args = production.build_argument_parser().parse_args(['--device', 'cpu', '--source-language', 'ja', '--ocr-version', 'PP-OCRv6', '--text-detection-model-name', 'PP-OCRv6_medium_det', '--text-recognition-model-name', 'PP-OCRv6_medium_rec'])
    detector = production.create_textline_detector(args, required=True)
    def recognize(crop, index):
        raw_path = output / 'raw' / f'{index}.json'
        production.write_page_bboxes_from_ocr(Path(crop), raw_path, detector, 'paddleocr-ppocrv6', 'semantic', args)
        result = json.loads(raw_path.read_text())
        return '\n'.join(str(item.get('ocrText', '')) for item in result['items'] if item.get('ocrText'))
    return recognize, lambda: production.close_textline_detector(detector), {'models': PADDLE_PINS, 'mode': 'production detection + recognition + filtering per fixed padded block crop; timing not directly comparable to recognition-only engines'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', choices=['hayai', 'paddle-legacy'], required=True)
    parser.add_argument('--root', type=Path, required=True)
    parser.add_argument('--cache', type=Path, default=Path('/Volumes/exssd/AI/carrot-translation/extra-ocr-models'))
    parser.add_argument('--prepare-only', action='store_true')
    args = parser.parse_args()
    configure_cache(args.cache)
    if args.prepare_only:
        (prepare_hayai if args.engine == 'hayai' else prepare_paddle)(args.cache)
        return
    root = args.root.resolve()
    source = json.loads((root / 'benchmark-inputs.json').read_text())
    output = root / ('benchmark-' + args.engine)
    output.mkdir(exist_ok=True)
    started = time.perf_counter()
    recognize, close, metadata = initialize(args.engine, args.cache, output)
    initialized = time.perf_counter()
    packages = ['torch', 'transformers', 'huggingface-hub'] if args.engine == 'hayai' else ['paddlepaddle', 'paddleocr', 'paddlex']
    metadata.update(pythonExecutable=sys.executable, pythonVersion=sys.version, device='cpu', paddingPx=16, packageVersions={name: importlib.metadata.version(name) for name in packages})
    blocks = 0
    failures = []
    page_seconds = 0.0
    try:
        for page in source['pages']:
            page_start = time.perf_counter()
            hints = []
            for block in page['blocks']:
                block_start = time.perf_counter()
                box = block['bbox']
                item = dict(id=block['id'], blockId=block['blockId'], x1=box[0], y1=box[1], x2=box[2], y2=box[3], geometryLocked=True)
                try:
                    item['ocrText'] = recognize(root / block['crop'], f"{page['pageIndex']:03d}-{block['id']:03d}")
                    item['status'] = 'ok'
                except Exception as error:
                    traceback.print_exc()
                    item.update(status='error', error=str(error), ocrText=None)
                    failures.append({'pageIndex': page['pageIndex'], 'blockId': block['blockId'], 'error': str(error)})
                item['elapsedSeconds'] = time.perf_counter() - block_start
                hints.append(item)
                blocks += 1
            result = {'engine': args.engine, 'items': hints, 'effectRegions': [], 'elapsedSeconds': time.perf_counter()-page_start, 'identity': metadata}
            page_seconds += result['elapsedSeconds']
            (output / f"{page['pageIndex']:03d}.json").write_text(json.dumps(result,ensure_ascii=False,indent=2))
            print(json.dumps({'page': page['pageIndex'], 'count': len(hints), 'seconds': result['elapsedSeconds']}),flush=True)
    finally:
        close()
    summary = dict(engine=args.engine, status='error' if failures else 'ok', pageCount=len(source['pages']), blockCount=blocks, loadSeconds=initialized-started, totalSeconds=time.perf_counter()-started, inferenceSeconds=time.perf_counter()-initialized, errors=failures, identity=metadata)
    (output / 'run-summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
    status = dict(summary, status='failed' if failures else 'completed', pageProcessingSeconds=page_seconds, startupAndProcessOverheadSeconds=summary['totalSeconds']-page_seconds, error=None if not failures else failures)
    (output / 'status.json').write_text(json.dumps(status,ensure_ascii=False,indent=2))
    print(json.dumps(summary,ensure_ascii=False),flush=True)


if __name__ == '__main__':
    main()
