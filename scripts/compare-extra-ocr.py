#!/usr/bin/env python3
"""Reproducible read-only chapter OCR comparison on copied original images."""
import argparse
import csv
import hashlib
import html
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
import time

REPO = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = REPO / '.tmp/ocr-comparison-20261118'
DEFAULT_CHAPTER = Path('/Users/woo/Library/Application Support/manga-gemma-translator/library/works/a3169ccc-890e-4d6c-aa37-39d4b7133ac2/chapters/64d3b218-8ab2-4ac8-b294-556fb48364fe/chapter.json')
DEFAULT_REFERENCE = Path('/Volumes/exssd/Comic/trans/Blush-DC-Chapter-04/OCR-Japanese-reviewed.tsv')
ENGINES = ['hayai', 'hunyuan', 'paddle-legacy', 'manga_ocr', 'mit48px', 'mit48px_ctc', 'hayai_ocr_v2', 'paddleocr_vl_manga', 'ppv6_onnx', 'google_screen_ai_ocr', 'macos_ocr']


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def prepare(args):
    from PIL import Image
    root = args.output.resolve()
    snapshot = root / 'benchmark-inputs.json'
    if snapshot.exists():
        verify_inputs(root)
        print(f'Existing verified snapshot: {snapshot}')
        return
    chapter = json.loads(args.chapter.read_text(encoding='utf-8'))
    by_id = {page['id']: page for page in chapter['pages']}
    pages = [by_id[page_id] for page_id in chapter['pageOrder']]
    references = {}
    if args.reference.exists():
        with args.reference.open(encoding='utf-8-sig', newline='') as source:
            references = {row['block_id']: row['source_text'] for row in csv.DictReader(source, delimiter='\t')}
        shutil.copyfile(args.reference, root / 'benchmark-reference-unverified.tsv')
    items = []
    for page_index, page in enumerate(pages, 1):
        source = Path(page['imagePath'])
        target = root / 'inputs' / f'{page_index:03d}{source.suffix.lower()}'
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        with Image.open(target) as image:
            width, height = image.size
        if (width, height) != (page['width'], page['height']):
            raise ValueError(f'Original dimension mismatch: {source}')
        blocks = {block['id']: block for block in page['blocks']}
        order = page.get('blockOrder') or list(blocks)
        if set(order) != set(blocks) or len(order) != len(blocks):
            raise ValueError('Invalid block order')
        regions, mapping = [], []
        for number, block_id in enumerate(order, 1):
            block = blocks[block_id]
            box = block['bbox']
            sx, sy = (1, 1) if block.get('bboxSpace') == 'pixels' else (width / 1000, height / 1000)
            bounds = [max(0, box['x'] * sx), max(0, box['y'] * sy), min(width, (box['x'] + box['w']) * sx), min(height, (box['y'] + box['h']) * sy)]
            if not 0 <= bounds[0] < bounds[2] <= width or not 0 <= bounds[1] < bounds[3] <= height:
                raise ValueError(f'Invalid block geometry: {block_id}')
            # Current selected snapshot has no recognitionBboxes. Fail rather than silently
            # use stale geometry if a future snapshot adds them; app key must then be checked.
            if block.get('workflowOrigin', {}).get('recognitionBboxes'):
                raise ValueError('Recognition subboxes require app geometry-key verification')
            regions.append(dict(id=number, regionId=block_id, kind='dialogue', bbox=bounds,
                                detectorConfidence=block.get('confidence', 0), sourceDetectionIds=[]))
            crop_path = root / 'crops' / f'{page_index:03d}-{number:03d}.png'
            crop_path.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(target) as image:
                image.crop((math.floor(bounds[0]), math.floor(bounds[1]), math.ceil(bounds[2]), math.ceil(bounds[3]))).save(crop_path)
            mapping.append(dict(id=number, blockId=block_id, bbox=bounds,
                                crop=str(crop_path.relative_to(root)), reference=references.get(block_id),
                                priorAppText=block.get('sourceText', '')))
        manifest = root / 'inputs' / f'{page_index:03d}-regions.json'
        write_json(manifest, dict(schemaVersion='hayai-dialogue-effect-separated-v1', width=width, height=height,
                                  dialogueRegions=regions, effectRegions=[], diagnostics={}))
        items.append(dict(pageIndex=page_index, pageId=page['id'], name=page['name'], originalPath=str(source),
                          image=str(target.relative_to(root)), imageSha256=digest(target),
                          regions=str(manifest.relative_to(root)), regionsSha256=digest(manifest), blocks=mapping))
    write_json(snapshot, dict(chapterId=chapter['id'], sourceChapter=str(args.chapter), sourceChapterSha256=digest(args.chapter),
                              pageCount=len(items), blockCount=sum(len(item['blocks']) for item in items),
                              referenceStatus='unverified reference, not ground truth', pages=items))
    for engine in ENGINES:
        write_json(root / f'benchmark-batch-{engine}.json', [dict(image=str(root / item['image']), regions=str(root / item['regions']),
            output=str(root / f'benchmark-{engine}' / f'{item["pageIndex"]:03d}.json')) for item in items])
    verify_inputs(root)
    print(str(snapshot))


def verify_inputs(root):
    data = json.loads((root / 'benchmark-inputs.json').read_text())
    if data['pageCount'] != 16 or data['blockCount'] != 49:
        raise ValueError('Expected 16 pages and 49 fixed app blocks')
    ids = []
    for page in data['pages']:
        if digest(root / page['image']) != page['imageSha256'] or digest(root / page['regions']) != page['regionsSha256']:
            raise ValueError('Snapshot integrity mismatch')
        regions = json.loads((root / page['regions']).read_text())['dialogueRegions']
        if [(r['id'], r['regionId']) for r in regions] != [(b['id'], b['blockId']) for b in page['blocks']]:
            raise ValueError('Region / block identifier mismatch')
        ids.extend(block['blockId'] for block in page['blocks'])
    if len(set(ids)) != 49:
        raise ValueError('Duplicate block IDs')
    return data


def run(args):
    root = args.output.resolve()
    data = verify_inputs(root)
    for engine in args.engines:
        directory = root / f'benchmark-{engine}'
        status_path = directory / 'status.json'
        if status_path.exists() and json.loads(status_path.read_text()).get('status') == 'completed':
            print(f'{engine}: already completed', flush=True)
            continue
        directory.mkdir(parents=True, exist_ok=True)
        command = [str(args.python), '-u', str(REPO / 'src/main/runtime/extra-ocr.py'), '--engine', engine,
                   '--device', 'cpu', '--source-language', 'ja', '--cache-dir', str(args.cache),
                   '--batch', str(root / f'benchmark-batch-{engine}.json')]
        write_json(status_path, dict(engine=engine, status='running', command=command))
        start = time.perf_counter()
        with (directory / 'stdout.jsonl').open('w') as stdout, (directory / 'stderr.log').open('w') as stderr:
            result = subprocess.run(command, stdout=stdout, stderr=stderr)
        total = time.perf_counter() - start
        pages, error = [], None
        try:
            for page in data['pages']:
                output = json.loads((directory / f'{page["pageIndex"]:03d}.json').read_text())
                if [item['id'] for item in output['items']] != [block['id'] for block in page['blocks']]:
                    raise ValueError('Output IDs differ from fixed input')
                pages.append(output)
        except Exception as failure:
            error = str(failure)
        inference = sum(page.get('elapsedSeconds', 0) for page in pages)
        status = dict(engine=engine, status='completed' if result.returncode == 0 and not error else 'failed',
                      exitCode=result.returncode, totalSeconds=total, pageProcessingSeconds=inference,
                      startupAndProcessOverheadSeconds=total-inference, pageCount=len(pages),
                      blockCount=sum(len(page['items']) for page in pages), command=command,
                      identity=pages[0].get('identity') if pages else None, error=error)
        write_json(status_path, status)
        print(json.dumps(status, ensure_ascii=False), flush=True)


def report(args):
    root = args.output.resolve()
    data = verify_inputs(root)
    statuses, results = {}, {}
    for engine in ENGINES:
        directory = root / f'benchmark-{engine}'
        path = directory / 'status.json'
        statuses[engine] = json.loads(path.read_text()) if path.exists() else {'status': 'not_run'}
        results[engine] = {}
        for page in data['pages']:
            output = directory / f'{page["pageIndex"]:03d}.json'
            if output.exists():
                payload = json.loads(output.read_text())
                for item in payload.get('items', payload.get('hints', [])):
                    results[engine][(page['pageIndex'], item['id'])] = item.get('ocrText', '')
    for engine, output in results.items():
        statuses[engine]['producedBlocks'] = len(output)
        statuses[engine]['emptyBlocks'] = sum(not text.strip() for text in output.values())
        statuses[engine]['outputCharacters'] = sum(len(text) for text in output.values())
    for engine in ENGINES:
        directory = root / f'benchmark-{engine}'
        if not directory.exists():
            continue
        with (directory / 'OCR-Japanese.tsv').open('w', encoding='utf-8-sig', newline='') as target:
            writer = csv.writer(target, delimiter='\t')
            writer.writerow(['chapter_id', 'page_id', 'page_index', 'page_name', 'block_id', 'block_order', 'source_text', 'translated_text', 'review_status', 'review_note'])
            for page in data['pages']:
                for block_index, block in enumerate(page['blocks']):
                    key = (page['pageIndex'], block['id'])
                    if key in results[engine]:
                        writer.writerow([data['chapterId'], page['pageId'], page['pageIndex']-1, page['name'], block['blockId'], block_index, results[engine][key], '', '', f'OCR comparison: {engine}; unreviewed'])
    columns = ['page', 'block_id', 'reference_unverified'] + ENGINES
    rows = []
    for page in data['pages']:
        for block in page['blocks']:
            rows.append([page['name'], block['blockId'], block.get('reference') or ''] +
                        [results[engine].get((page['pageIndex'], block['id']), '[NOT PRODUCED]') for engine in ENGINES])
    with (root / 'benchmark-comparison.tsv').open('w', encoding='utf-8-sig', newline='') as target:
        writer = csv.writer(target, delimiter='\t'); writer.writerow(columns); writer.writerows(rows)
    esc = lambda value: html.escape(str(value))
    def number(value):
        return f'{value:.2f}' if isinstance(value, (int, float)) else '—'
    def device(status):
        identity = status.get('identity') or {}
        selected = identity.get('actualDevice', identity.get('device', identity.get('backend', '—')))
        backend = identity.get('backend')
        return f'{selected} / {backend}' if backend in ('metal', 'cuda', 'vulkan') else selected
    summaries = ''.join(f'<tr><td>{esc(engine)}</td><td>{esc(status["status"])}</td><td>{esc(device(status))}</td><td>{number(status.get("totalSeconds"))}</td><td>{number(status.get("pageProcessingSeconds"))}</td><td>{number(status.get("startupAndProcessOverheadSeconds"))}</td><td>{esc(status.get("blockCount", "—"))}</td><td>{esc(status.get("emptyBlocks", "—"))}</td></tr>' for engine, status in statuses.items())
    identities = '<details><summary>엔진별 실행 설정과 비교 범위</summary>' + ''.join(f'<h3>{esc(engine)}</h3><pre>{esc(json.dumps(status.get("identity") or {}, ensure_ascii=False, indent=2))}</pre>' for engine, status in statuses.items()) + '</details>'
    sections = []
    for page in data['pages']:
        for block in page['blocks']:
            cards = ''.join(f'<div class="result"><h4>{esc(engine)}</h4><pre>{esc(results[engine].get((page["pageIndex"], block["id"]), "미생성 / 실패 로그 확인"))}</pre></div>' for engine in ENGINES)
            sections.append(f'<section><h2>{esc(page["name"])} · 블록 {block["id"]}</h2><div class="original"><img loading="lazy" src="{esc(block["crop"])}"><div><h3>검증되지 않은 참고 원문</h3><pre>{esc(block.get("reference") or "없음")}</pre><small>{esc(block["blockId"])}</small></div></div><div class="grid">{cards}</div></section>')
    document = '<!doctype html><html lang="ko"><meta charset="utf-8"><title>Blush DC 04 OCR 비교</title><style>body{font:16px system-ui;margin:32px;background:#f5f5f5;color:#171717}h1{margin-bottom:8px}.table-scroll{overflow-x:auto}table{border-collapse:collapse;background:white;min-width:1060px}td,th{padding:8px 16px;border:1px solid #ddd;text-align:left}section{margin:32px 0;padding:24px;background:white;border-radius:12px}.original{display:flex;gap:24px;align-items:flex-start}.original img{max-width:360px;max-height:500px;object-fit:contain;border:1px solid #ccc}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:24px}.result{padding:12px;border:1px solid #ddd}h4{margin:0 0 12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:16px system-ui}small{overflow-wrap:anywhere}@media(max-width:700px){body{margin:12px}.original{display:block}.original img{max-width:100%}}</style><h1>Blush DC Chapter 04 · OCR 비교</h1><p>원본 16페이지 · 고정 영역 49개 · 번역/인페인팅 없는 동일 입력. 참고 TSV는 정답 검증을 하지 않아 정확도 순위를 계산하지 않습니다. 빈 문자열은 실제 빈 인식, 미생성은 실패/미실행입니다. 페이지 시간에는 crop 전처리·결과 저장이 포함됩니다. 시작·프로세스 부대 시간은 총 시간에서 페이지 시간을 뺀 값으로, 모델 로딩·다운로드 등을 포함하며 순수 로딩 시간 실측은 아닙니다. Hunyuan은 F16 GPU Metal이고 첫 페이지 처리 시간에 모델·서버 지연 초기화가 포함됩니다. 나머지 엔진은 CPU 또는 OS 관리 장치입니다. 장치나 전처리가 달라 총 시간으로 직접 속도 순위를 정할 수 없습니다.</p><p><strong>앱 입력 기준 비교:</strong> 기존 49개 블록에는 줄별 recognitionBboxes가 없습니다. 여러 줄·열이 섞인 블록도 그대로 사용하므로 줄 인식 전용 MIT48/CTC/PPv6에 불리할 수 있습니다. 이는 동일 앱 블록을 처리한 결과 비교이며, 줄별 입력을 맞춘 모델 자체 정확도 순위가 아닙니다. 모든 추가 엔진에 같은 흰색 16px 여백을 적용했습니다. 기존 Hayai는 production recognizer를 고정 crop에 호출한 기준선이며 전체 앱 페이지 파이프라인 재실행은 아닙니다. 기존 Paddle는 crop 내부 검출·인식·필터링까지 실행하므로 인식 전용 엔진과 처리 범위가 다릅니다.</p><div class="table-scroll"><table><tr><th>엔진</th><th>상태</th><th>실제 장치</th><th>총 시간(s)</th><th>페이지 처리(s)</th><th>시작·프로세스 부대 시간(s)</th><th>블록 수</th><th>빈 결과</th></tr>'+summaries+'</table></div>'+identities+''.join(sections)+'</html>'
    (root / 'benchmark-comparison.html').write_text(document, encoding='utf-8')
    write_json(root / 'benchmark-summary.json', statuses)
    print(root / 'benchmark-comparison.html')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['prepare', 'verify', 'run', 'report'])
    parser.add_argument('--output', type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument('--chapter', type=Path, default=DEFAULT_CHAPTER)
    parser.add_argument('--reference', type=Path, default=DEFAULT_REFERENCE)
    parser.add_argument('--python', type=Path, default=Path('/Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python'))
    parser.add_argument('--cache', type=Path, default=Path('/Volumes/exssd/AI/carrot-translation/extra-ocr-models'))
    parser.add_argument('--engines', nargs='+', choices=ENGINES, default=ENGINES[3:])
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    if args.action == 'verify':
        print('Verified', verify_inputs(args.output)['blockCount'], 'fixed blocks')
    else:
        globals()[args.action](args)


if __name__ == '__main__':
    main()
