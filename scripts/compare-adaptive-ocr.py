#!/usr/bin/env python3
"""Read-only six-engine comparison using shared production region manifests."""
import argparse
import csv
import html
import importlib.util
import json
import math
from pathlib import Path
import time
from types import SimpleNamespace

REPO = Path(__file__).resolve().parents[1]
ROOT = REPO / '.tmp/adaptive-ocr-chatgpt'
ENGINES = ['hayai', 'hayai_ocr_v2', 'manga_ocr', 'google_screen_ai_ocr', 'paddle-legacy', 'chatgpt']


def module(name, file):
    spec = importlib.util.spec_from_file_location(name, REPO / 'scripts' / file)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def shared():
    helper = module('adaptive_snapshot', 'title-region-comparison.py')
    helper.previous.ENGINES = ENGINES
    helper.previous.verify_inputs = helper.verify
    return helper


def prepare(args):
    helper = shared()
    helper.prepare(args)
    from PIL import Image
    for page in helper.verify(args.output)['pages']:
        manifest = json.loads((args.output / page['regions']).read_text())
        with Image.open(args.output / page['image']) as image:
            for region in manifest['dialogueRegions']:
                for index, box in enumerate(region.get('recognitionBboxes', []), 1):
                    image.crop((math.floor(box[0]), math.floor(box[1]), math.ceil(box[2]), math.ceil(box[3]))).save(args.output / 'crops' / f'{page["pageIndex"]:03d}-{region["id"]:03d}-segment-{index}.png')


def extra(args):
    shared().previous.run(args)


def local(args):
    helper = shared()
    data = helper.verify(args.output)
    old = module('adaptive_existing', 'compare-existing-ocr.py')
    old.configure_cache(args.cache)
    engine = args.action
    if engine == 'paddle': engine = 'paddle-legacy'
    directory = args.output / f'benchmark-{engine}'
    directory.mkdir(exist_ok=True)
    start = time.monotonic()
    if engine == 'hayai':
        production = old.load_production('hayai-bboxes.py')
        model, tokenizer, processor, device = production.load_runtime(SimpleNamespace(device='cpu'))
        identity = {'engine': engine, 'device': str(device), 'model': production.MODEL_ID, 'revision': production.MODEL_REVISION, 'beam': 1, 'mode': 'production process_page, manifest segments and adaptive dense-line recognition'}
        close = lambda: None
    else:
        recognize, close, identity = old.initialize(engine, args.cache, directory)
        identity = dict(identity, device='cpu', mode='production Paddle detection/recognition/filtering per shared recognition segment')
    page_seconds = 0
    count = 0
    try:
        from PIL import Image
        for page in data['pages']:
            begin = time.monotonic()
            target = directory / f'{page["pageIndex"]:03d}.json'
            if engine == 'hayai':
                result = production.process_page(image_path=args.output / page['image'], region_path=args.output / page['regions'], output_path=target, model=model, tokenizer=tokenizer, processor=processor, device=device, batch_size=1, max_new_tokens=128, max_num_patches=256)
            else:
                manifest = json.loads((args.output / page['regions']).read_text())
                items = []
                with Image.open(args.output / page['image']) as image:
                    for block, region in zip(page['blocks'], manifest['dialogueRegions']):
                        parts = []
                        for index, box in enumerate(region.get('recognitionBboxes') or [region['bbox']]):
                            crop = directory / f'{page["pageIndex"]:03d}-{block["id"]:03d}-{index}-input.png'
                            image.crop((math.floor(box[0]), math.floor(box[1]), math.ceil(box[2]), math.ceil(box[3]))).save(crop)
                            parts.append(recognize(crop, crop.stem))
                        box = region['bbox']
                        items.append(dict(id=block['id'], blockId=block['blockId'], x1=box[0], y1=box[1], x2=box[2], y2=box[3], geometryLocked=True, ocrText='\n'.join(parts)))
                result = dict(items=items, effectRegions=[])
            elapsed = time.monotonic()-begin
            page_seconds += elapsed
            count += len(result['items'])
            result.update(elapsedSeconds=elapsed, identity=identity)
            write(target, result)
            print(page['pageIndex'], len(result['items']), round(elapsed, 2), flush=True)
    finally:
        close()
    total = time.monotonic()-start
    write(directory / 'status.json', dict(engine=engine, status='completed', pageCount=len(data['pages']), blockCount=count, totalSeconds=total, pageProcessingSeconds=page_seconds, startupAndProcessOverheadSeconds=total-page_seconds, identity=identity))


def report(args):
    data = shared().verify(args.output)
    statuses, texts = {}, {}
    for engine in ENGINES:
        directory = args.output / f'benchmark-{engine}'
        status_path = directory / 'status.json'
        statuses[engine] = json.loads(status_path.read_text()) if status_path.exists() else {'status':'not_run'}
        texts[engine] = {}
        for page in data['pages']:
            path = directory / f'{page["pageIndex"]:03d}.json'
            if not path.exists(): continue
            raw = json.loads(path.read_text())
            items = raw.get('items', raw.get('hints', []))
            assert [x['id'] for x in items] == [b['id'] for b in page['blocks']], (engine,page['pageIndex'])
            for item, block in zip(items,page['blocks']):
                assert all(abs(item[k]-v)<.001 for k,v in zip(['x1','y1','x2','y2'],block['bbox'])), (engine,block)
                texts[engine][(page['pageIndex'],block['id'])] = item.get('ocrText') or ''
        statuses[engine]['producedBlocks'] = len(texts[engine])
        statuses[engine]['emptyBlocks'] = sum(not t.strip() for t in texts[engine].values())
    esc = lambda value: html.escape(str(value))
    summaries = ''.join(f'<tr><td>{esc(e)}</td><td>{esc(s["status"])}</td><td>{s["producedBlocks"]}</td><td>{s["emptyBlocks"]}</td><td>{esc(round(s.get("totalSeconds",0),2))}</td><td>{esc(s.get("identity",{}).get("model",s.get("identity",{}).get("device","CPU/OS 관리")))}</td></tr>' for e,s in statuses.items())
    sections, rows = [], []
    for page in data['pages']:
        manifest = json.loads((args.output/page['regions']).read_text())
        for block,region in zip(page['blocks'],manifest['dialogueRegions']):
            key=(page['pageIndex'],block['id'])
            cards=''.join(f'<article><h4>{esc(e)}</h4><pre>{esc(texts[e].get(key,"[미생성]"))}</pre></article>' for e in ENGINES)
            segments=''.join(f'<img class="segment" loading="lazy" src="crops/{page["pageIndex"]:03d}-{block["id"]:03d}-segment-{i}.png">' for i in range(1,len(region.get('recognitionBboxes',[]))+1))
            sections.append(f'<section id="p{page["pageIndex"]}-b{block["id"]}"><h2>{esc(page["name"])} · 블록 {block["id"]}</h2><div class="input"><img loading="lazy" src="{esc(block["crop"])}"><div>{"자동 분리된 인식 영역 (순서대로)" if segments else "공통 입력 영역"}<div class="segments">{segments}</div></div></div><div class="grid">{cards}</div></section>')
            rows.append([page['name'],block['blockId']]+[texts[e].get(key,'[미생성]') for e in ENGINES])
    with (args.output/'benchmark-comparison.tsv').open('w',encoding='utf-8-sig',newline='') as file:
        writer=csv.writer(file,delimiter='\t');writer.writerow(['page','block_id']+ENGINES);writer.writerows(rows)
    document='''<!doctype html><html lang="ko"><meta charset="utf-8"><title>자동 영역 개선 · 6종 OCR 비교</title><style>body{font:16px system-ui;margin:24px;background:#f5f5f5;color:#171717}section{margin:24px 0;padding:20px;background:white}h4{margin:0 0 10px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:16px system-ui}.scroll{overflow-x:auto}table{border-collapse:collapse;background:white;min-width:850px}th,td{padding:10px;border:1px solid #ccc;text-align:left}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:16px}article{padding:12px;border:1px solid #ccc}.input{display:flex;gap:20px;align-items:flex-start}.input>img{max-width:360px;max-height:500px;object-fit:contain}.segments{display:flex;gap:8px;flex-wrap:wrap}.segment{max-width:180px;max-height:320px;object-fit:contain}@media(max-width:700px){body{margin:12px}.input{display:block}.input>img{max-width:100%}}</style><h1>자동 영역 개선 · 6종 OCR 비교</h1>'''
    document+=f'<p>원본 {data["pageCount"]}페이지 · 논리 블록 {data["blockCount"]}개. 사용자 평가 순서의 5개 모델과 기존 ChatGPT 연결을 비교합니다. 정답 전사가 없어 정확도 순위는 계산하지 않습니다.</p><p>공통 검출 영역을 사용하고, 자동 세로줄 영역은 모든 엔진에 같은 순서로 전달합니다. Hayai 두 모델은 밀집된 가로쓰기 본문을 자동으로 줄별 인식한 뒤 원래 블록으로 합칩니다. ChatGPT는 클라우드 모델이며 나머지는 CPU/OS 관리 장치입니다. 모델별 전처리·네트워크·초기화가 달라 총시간을 직접적인 속도 순위로 해석할 수 없습니다. 일반 Hayai/Paddle 입력에는 별도 흰 여백을 추가하지 않으며, 추가 엔진 3종·ChatGPT와 Hayai 자동 분리 줄에는 16px 흰 여백이 적용됩니다. 직전 보고서의 모든 엔진에 같은 여백을 적용했다는 설명은 부정확했으며 이 비교에서는 실제 처리 경로를 명시합니다. 빈 인식과 미생성/실패는 구분합니다.</p><p><a href="../geometry-comparison.html">16페이지 영역 변경 검증</a> · <a href="#p3-b2">003 블록2</a> · <a href="#p5-b2">005 블록2</a> · <a href="#p16-b1">016 블록1</a></p><div class="scroll"><table><tr><th>엔진</th><th>상태</th><th>출력 블록</th><th>빈 인식</th><th>전체 초</th><th>모델/장치</th></tr>{summaries}</table></div>'
    document+=''.join(sections)+'</html>'
    (args.output/'benchmark-comparison.html').write_text(document)
    write(args.output/'benchmark-summary.json',statuses)
    print(args.output/'benchmark-comparison.html')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['prepare','extra','hayai','paddle','report'])
    parser.add_argument('--output',type=Path,default=ROOT/'comparison')
    parser.add_argument('--manifests',type=Path,default=ROOT/'corrected')
    parser.add_argument('--python',type=Path,default=Path('/Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python'))
    parser.add_argument('--cache',type=Path,default=Path('/Volumes/exssd/AI/carrot-translation/extra-ocr-models'))
    parser.add_argument('--engines',nargs='+',choices=['hayai_ocr_v2','manga_ocr','google_screen_ai_ocr'],default=['hayai_ocr_v2','manga_ocr','google_screen_ai_ocr'])
    args=parser.parse_args();args.output=args.output.resolve();args.output.mkdir(parents=True,exist_ok=True)
    (local if args.action in ['hayai','paddle'] else globals()[args.action])(args)


if __name__=='__main__':main()
