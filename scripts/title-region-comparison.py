#!/usr/bin/env python3
"""Fresh production-region OCR benchmark; preserves previous comparison inputs."""
import argparse
import html
import importlib.util
import json
import math
from pathlib import Path
import shutil

REPO = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('previous_comparison', REPO / 'scripts/compare-extra-ocr.py')
previous = importlib.util.module_from_spec(spec)
spec.loader.exec_module(previous)
DEFAULT_ROOT = REPO / '.tmp/title-region-regrouping/comparison'


def verify(root):
    data = json.loads((root / 'benchmark-inputs.json').read_text())
    assert data['pageCount'] == len(data['pages']) == 16
    ids = []
    for page in data['pages']:
        assert previous.digest(root / page['image']) == page['imageSha256']
        assert previous.digest(root / page['regions']) == page['regionsSha256']
        regions = json.loads((root / page['regions']).read_text())['dialogueRegions']
        assert [(r['id'], r['regionId'], r['bbox']) for r in regions] == [(b['id'], b['blockId'], b['bbox']) for b in page['blocks']]
        ids.extend(b['blockId'] for b in page['blocks'])
    assert len(ids) == len(set(ids)) == data['blockCount']
    return data


def prepare(args):
    from PIL import Image
    oldroot = REPO / '.tmp/ocr-comparison-20261118'
    source = json.loads((oldroot / 'benchmark-inputs.json').read_text())
    root = args.output
    if (root / 'benchmark-inputs.json').exists():
        raise ValueError('Refusing to overwrite a benchmark snapshot; use a new output directory')
    pages = []
    for old in source['pages']:
        tag = f'{old["pageIndex"]:03d}'
        image = root / old['image']
        image.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(oldroot / old['image'], image)
        manifest = json.loads((args.manifests / f'{tag}.json').read_text())
        blocks = []
        for region in manifest['dialogueRegions']:
            region['regionId'] = f'{old["pageId"]}-{region["regionId"]}'
            box = region['bbox']
            crop = root / 'crops' / f'{tag}-{region["id"]:03d}.png'
            crop.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(image) as original:
                original.crop((math.floor(box[0]), math.floor(box[1]), math.ceil(box[2]), math.ceil(box[3]))).save(crop)
            blocks.append(dict(id=region['id'], blockId=region['regionId'], bbox=box, crop=str(crop.relative_to(root)), reference=None, priorAppText=''))
        # Benchmarks compare dialogue only; preserve all production effect evidence separately.
        manifest['effectRegions'] = []
        regions_path = root / old['regions']
        previous.write_json(regions_path, manifest)
        pages.append(dict(old, blocks=blocks, regionsSha256=previous.digest(regions_path)))
    snapshot = dict(source, pages=pages, blockCount=sum(len(p['blocks']) for p in pages), referenceStatus='No gold transcription; fresh production detection and postprocessing', previousSavedBlockCount=source['blockCount'], geometrySource=str(args.manifests.resolve()))
    previous.write_json(root / 'benchmark-inputs.json', snapshot)
    for engine in previous.ENGINES:
        previous.write_json(root / f'benchmark-batch-{engine}.json', [dict(image=str(root / p['image']), regions=str(root / p['regions']), output=str(root / f'benchmark-{engine}' / f'{p["pageIndex"]:03d}.json')) for p in pages])
    verify(root)
    print(f'Prepared {len(pages)} pages / {snapshot["blockCount"]} dialogue regions')


def report(args):
    data = verify(args.output)
    previous.report(args)
    path = args.output / 'benchmark-comparison.html'
    document = path.read_text()
    start = document.index('<p>원본 16페이지')
    end = document.index('<div class="table-scroll">', start)
    note = f'''<p>원본 {data['pageCount']}페이지 · 새 검출 후처리 영역 {data['blockCount']}개 · 모든 엔진에 동일 영역 입력. 기존 저장 블록 {data['previousSavedBlockCount']}개를 재사용한 이전 비교와 구분됩니다. 정답 전사가 없으므로 정확도 순위를 계산하지 않습니다.</p>
<p>검출 후처리 변경 전·후는 동일한 원시 검출 결과로 비교했습니다. <a href="../geometry-comparison.html">16페이지 영역 회귀 검증과 전·후 이미지</a>. 효과음 영역은 별도 검증하고 이 OCR 비교에서는 제외했습니다. 원본 및 보관함은 수정하지 않았습니다.</p>
<p>Hunyuan F16은 GPU Metal이며 첫 페이지에 서버 초기화가 포함됩니다. 나머지는 CPU 또는 OS 관리 장치입니다. 페이지 처리 시간에는 crop 전처리와 저장이 포함됩니다. 총 시간으로 직접 속도 순위를 정할 수 없습니다. 추가 엔진 실행 중 앱 패키지 서명 작업이 병행되어 일부 시간에 배경 CPU·디스크 작업의 영향이 있을 수 있습니다. 추가 엔진과 Hunyuan은 production 영역 판독 경로를 사용합니다. 기존 Hayai는 production recognizer에 고정 전체 crop을 전달한 기준선이며, 기존 Paddle는 crop 내부 검출·인식·필터링까지 수행합니다. 모든 엔진의 crop에 흰색16px 여백이 적용됩니다. 여러 줄·열이 섞인 블록은 줄 인식 전용 MIT48/CTC/PPv6에 불리할 수 있습니다. 줄별 입력을 맞춘 모델 자체 정확도 비교가 아닙니다.</p>'''
    before_after_rows = []
    for engine in previous.ENGINES:
        texts = []
        for directory in [REPO / '.tmp/ocr-comparison-20261118', args.output]:
            source = directory / f'benchmark-{engine}' / '001.json'
            payload = json.loads(source.read_text()) if source.exists() else {}
            values = payload.get('items', payload.get('hints', []))
            texts.extend((values[i].get('ocrText') or '빈 인식') if i < len(values) else '미생성' for i in range(2))
        before_after_rows.append('<tr><td>'+html.escape(engine)+'</td>'+''.join('<td><pre>'+html.escape(value)+'</pre></td>' for value in texts)+'</tr>')
    note += '<h2>1페이지 · 영역 수정 전후 OCR</h2><p>이전 블록1은 장 번호와 제목 첫 글자를 함께 포함했고, 이전 블록2에는 나머지 제목만 있었습니다. 새 블록1은 장 번호, 새 블록2는 제목 전체입니다. 서로 다른 crop의 결과이므로 정확도 점수가 아니라 영역 수정 효과를 확인하는 표입니다.</p><div class="table-scroll"><table><tr><th>엔진</th><th>이전 블록1</th><th>이전 블록2</th><th>새 장 번호</th><th>새 제목</th></tr>'+''.join(before_after_rows)+'</table></div>'
    document = document[:start] + note + document[end:]
    document = document.replace('검증되지 않은 참고 원문', '참고 원문 (정답 미제공)')
    path.write_text(document)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['prepare','verify','run','report'])
    parser.add_argument('--output', type=Path, default=DEFAULT_ROOT)
    parser.add_argument('--manifests', type=Path, default=REPO / '.tmp/title-region-regrouping/corrected')
    parser.add_argument('--python', type=Path, default=Path('/Volumes/exssd/AI/carrot-translation/extra-ocr-venv/bin/python'))
    parser.add_argument('--cache', type=Path, default=Path('/Volumes/exssd/AI/carrot-translation/extra-ocr-models'))
    parser.add_argument('--engines', nargs='+', choices=previous.ENGINES[3:], default=previous.ENGINES[3:])
    args = parser.parse_args()
    args.output = args.output.resolve()
    args.output.mkdir(parents=True,exist_ok=True)
    previous.verify_inputs = verify
    if args.action == 'verify': print(verify(args.output)['blockCount'])
    elif args.action == 'run': previous.run(args)
    else: globals()[args.action](args)


if __name__ == '__main__':
    main()
