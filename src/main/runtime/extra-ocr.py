#!/usr/bin/env python3
"""Read immutable application regions using a selected additional OCR engine."""
import argparse
import contextlib
import json
import math
import sys
import time
from pathlib import Path
from PIL import Image, ImageOps

# Windows embedded Python isolates sys.path from the invoked script directory.
sys.path.insert(0, str(Path(__file__).resolve().parent))

ENGINES = ('manga_ocr', 'mit48px', 'mit48px_ctc', 'hayai_ocr_v2',
           'paddleocr_vl_manga', 'ppv6_onnx', 'google_screen_ai_ocr', 'macos_ocr',
           'manga_ocr_nar_small', 'baberu_ocr')


def load(args):
    if args.engine in ('manga_ocr_nar_small', 'baberu_ocr'):
        from local_ocr_adapters import load_local_recognizer
        return load_local_recognizer(args.engine)
    if args.engine in ('google_screen_ai_ocr', 'macos_ocr'):
        from extra_ocr_native import load_recognizer
    else:
        from extra_ocr_models import load_recognizer
    return load_recognizer(args.engine, args.device, args.cache_dir)


def validate_box(box, width, height):
    if (not isinstance(box, list) or len(box) != 4 or
        not all(isinstance(x, (float, int)) and math.isfinite(x) for x in box) or
        not 0 <= box[0] < box[2] <= width or not 0 <= box[1] < box[3] <= height):
        raise ValueError(f'Invalid OCR region: {box!r}')


def process_page(item, recognize, engine):
    started = time.perf_counter()
    manifest = json.loads(Path(item['regions']).read_text(encoding='utf-8'))
    if manifest.get('schemaVersion') != 'hayai-dialogue-effect-separated-v1':
        raise ValueError('Unsupported region schema')
    image = Image.open(item['image']).convert('RGB')
    if image.size != (manifest['width'], manifest['height']):
        raise ValueError('Source dimensions differ from region manifest')
    width, height = image.size
    seen = set()
    numeric_ids = set()
    items, effects = [], []
    for kind, regions in [('dialogue', manifest['dialogueRegions']), ('effect', manifest['effectRegions'])]:
        for region in regions:
            key = region['regionId']
            if key in seen:
                raise ValueError(f'Duplicate region ID: {key}')
            seen.add(key)
            box = region['bbox']
            validate_box(box, width, height)
            if kind == 'dialogue':
                number = region['id']
                if not isinstance(number, int) or number <= 0 or number in numeric_ids:
                    raise ValueError('Invalid or duplicate dialogue ID')
                numeric_ids.add(number)
            segments = region.get('recognitionBboxes')
            if segments is not None:
                if kind != 'dialogue' or not isinstance(segments, list) or not 2 <= len(segments) <= 8:
                    raise ValueError('Invalid dialogue recognition segments')
                for segment in segments:
                    validate_box(segment, width, height)
                    if not (segment[0] >= box[0] - .001 and segment[1] >= box[1] - .001 and
                            segment[2] <= box[2] + .001 and segment[3] <= box[3] + .001):
                        raise ValueError('Recognition segment escapes its logical region')
            boxes = segments or [box]
            parts = []
            for part in boxes:
                validate_box(part, width, height)
                bounds = (math.floor(part[0]), math.floor(part[1]), math.ceil(part[2]), math.ceil(part[3]))
                crop = ImageOps.expand(image.crop(bounds), border=16, fill='white')
                text = recognize(crop)
                if not isinstance(text, str):
                    raise TypeError('OCR adapter must return text')
                parts.append(text.strip())
            text = '\n'.join(parts)
            if kind == 'effect':
                effects.append(dict(regionId=key, bbox=box,
                    detectorConfidence=region.get('detectorConfidence', 0),
                    sourceDetectionIds=region.get('sourceDetectionIds', []), recognizedText=text))
                continue
            number = region['id']
            hint = dict(id=number, label='text', x1=box[0], y1=box[1], x2=box[2], y2=box[3],
                score=region.get('detectorConfidence', 0), ocrText=text, ocrEngine=engine,
                geometryLocked=True, reviewFragmentId=f'B{number:04d}', reviewStatus='confirmed',
                reviewOrder=1, sourceDetectionIds=region.get('sourceDetectionIds', []))
            if len(boxes) > 1:
                hint['recognitionSegments'] = [dict(x1=b[0], y1=b[1], x2=b[2], y2=b[3], ocrText=t)
                    for b, t in zip(boxes, parts)]
            items.append(hint)
    result = dict(schemaVersion='extra-ocr-regions-v1', engine=engine, width=width, height=height,
                  items=items, effectRegions=effects, identity=getattr(recognize, 'identity', {}), elapsedSeconds=time.perf_counter()-started)
    target = Path(item['output'])
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(target.suffix + '.tmp')
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    temporary.replace(target)
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--engine', choices=ENGINES, required=True)
    parser.add_argument('--device', choices=['cpu', 'gpu'], default='cpu')
    parser.add_argument('--cache-dir', required=True)
    parser.add_argument('--source-language', default='auto')
    parser.add_argument('--image')
    parser.add_argument('--regions')
    parser.add_argument('--output')
    parser.add_argument('--batch')
    parser.add_argument('--worker', action='store_true')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    # Model/package diagnostics must never corrupt the JSON-lines transport.
    with contextlib.redirect_stdout(sys.stderr):
        recognize = load(args)
        if hasattr(recognize, "set_source_language"):
            recognize.set_source_language(args.source_language)
    if args.check:
        print(json.dumps({'ok': True, 'engine': args.engine}))
        return
    if args.worker:
        for line in sys.stdin:
            request = {}
            try:
                request = json.loads(line)
                with contextlib.redirect_stdout(sys.stderr):
                    result = process_page(request, recognize, args.engine)
                print(json.dumps({'id': request['id'], 'ok': True, 'elapsed_ms': result['elapsedSeconds']*1000}), flush=True)
            except Exception as error:
                print(json.dumps({'id': request.get('id', ''), 'ok': False, 'error': str(error)}), flush=True)
        return
    batch = json.loads(Path(args.batch).read_text()) if args.batch else [vars(args)]
    for item in batch:
        with contextlib.redirect_stdout(sys.stderr):
            result = process_page(item, recognize, args.engine)
        print(json.dumps({'output': item['output'], 'engine': args.engine,
                          'count': len(result['items']), 'seconds': result['elapsedSeconds']}), flush=True)


if __name__ == '__main__':
    main()
