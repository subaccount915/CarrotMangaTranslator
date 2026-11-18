#!/usr/bin/env python3
"""Compare frozen production detector replay manifests and render auditable overlays."""
import argparse
import html
import json
from pathlib import Path
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[1]
ROOT = REPO / '.tmp/title-region-regrouping'
OLDROOT = REPO / '.tmp/ocr-comparison-20261118'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--corrected', type=Path, default=ROOT / 'corrected')
    args = parser.parse_args()
    original = json.loads((OLDROOT / 'benchmark-inputs.json').read_text())
    records = []
    cards = []
    (ROOT / 'overlays').mkdir(exist_ok=True)
    for page in original['pages']:
        tag = f'{page["pageIndex"]:03d}'
        before = json.loads((ROOT / 'baseline' / f'{tag}.json').read_text())
        after = json.loads((args.corrected / f'{tag}.json').read_text())
        changed_dialogue = before['dialogueRegions'] != after['dialogueRegions']
        changed_effect = before['effectRegions'] != after['effectRegions']
        oldboxes = [b['bbox'] for b in page['blocks']]
        baselineboxes = [r['bbox'] for r in before['dialogueRegions']]
        saved_matches = len(oldboxes) == len(baselineboxes) and all(abs(x-y) <= .001 for a,b in zip(oldboxes,baselineboxes) for x,y in zip(a,b))
        record = dict(page=tag,beforeDialogue=len(before['dialogueRegions']),afterDialogue=len(after['dialogueRegions']),beforeEffect=len(before['effectRegions']),afterEffect=len(after['effectRegions']),dialogueChanged=changed_dialogue,effectChanged=changed_effect,baselineMatchesSavedWithinPoint001=saved_matches)
        records.append(record)
        images = []
        for phase, manifest, color in [('before',before,'#ee3737'),('after',after,'#0090d0')]:
            im = Image.open(OLDROOT / page['image']).convert('RGB')
            draw = ImageDraw.Draw(im)
            for kind, prefix, fill in [('dialogueRegions','D',color),('effectRegions','FX','#a26a00')]:
                for region in manifest[kind]:
                    box = region['bbox']
                    draw.rectangle(box,outline=fill,width=3)
                    draw.text((max(1,box[0]),max(1,box[1]-13)),f'{prefix}{region["id"]}',fill=fill,stroke_width=1,stroke_fill='white')
            target = ROOT / 'overlays' / f'{tag}-{phase}.jpg'
            im.save(target,quality=93)
            images.append(f'<figure><figcaption>{"변경 전" if phase=="before" else "변경 후"}</figcaption><a href="overlays/{target.name}"><img loading="lazy" src="overlays/{target.name}"></a></figure>')
        status = '변경 있음' if changed_dialogue or changed_effect else '완전 동일'
        cards.append(f'<section><h2>{tag} · {status}</h2><p>일반 {record["beforeDialogue"]} → {record["afterDialogue"]} / 효과음 {record["beforeEffect"]} → {record["afterEffect"]} · 이전 저장 블록과 baseline 일치: {saved_matches}</p><div class="images">{"".join(images)}</div></section>')
    summary = dict(pageCount=len(records),unchangedPages=sum(not p['dialogueChanged'] and not p['effectChanged'] for p in records),changedPages=[p['page'] for p in records if p['dialogueChanged'] or p['effectChanged']],effectChangedPages=[p['page'] for p in records if p['effectChanged']],baselineSavedMismatchPages=[p['page'] for p in records if not p['baselineMatchesSavedWithinPoint001']],pages=records)
    (ROOT/'geometry-audit.json').write_text(json.dumps(summary,indent=2)+'\n')
    document = '<!doctype html><html lang="ko"><meta charset="utf-8"><title>검출 후처리 회귀 검증</title><style>body{font:16px system-ui;margin:24px;background:#f5f5f5}section{background:white;padding:20px;margin:24px 0}.images{display:flex;gap:16px}figure{margin:0;flex:1;min-width:0}img{width:100%;height:auto}pre{white-space:pre-wrap}@media(max-width:700px){body{margin:12px}.images{display:block}figure{margin-top:20px}}</style><h1>검출 후처리 · 16페이지 회귀 검증</h1><p>동일한 원본을 production 검출기로 처리하고, 보존한 동일 원시 검출 결과에 변경 전·후 후처리를 각각 적용했습니다. 일반 영역과 효과음 영역의 좌표·순서·출처 정보를 정확히 비교했습니다. 이전 앱 저장 블록과의 비교만 부동소수점 직렬화 오차 0.001px를 허용합니다. 빨강은 변경 전 일반 영역, 파랑은 변경 후 일반 영역, 갈색은 효과음입니다.</p><p><a href="comparison/benchmark-comparison.html">새 영역으로 실행한 11종 OCR 비교</a></p><pre>'+html.escape(json.dumps({k:v for k,v in summary.items() if k!='pages'},ensure_ascii=False,indent=2))+'</pre>'+''.join(cards)+'</html>'
    (ROOT/'geometry-comparison.html').write_text(document)
    print(json.dumps({k:v for k,v in summary.items() if k!='pages'},indent=2))


if __name__ == '__main__':
    main()
