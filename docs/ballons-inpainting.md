# BallonsTranslator 인페인팅

**설정 → 이미지 → 로컬 인페인팅**에서 Ballons LaMa Large, Ballons LaMa MPE, Ballons PatchMatch를 선택한다. 자동 인페인팅과 에디터에서 지정한 마스크의 인페인팅은 같은 모델 설정을 사용한다.

Ballons 엔진은 별도로 준비한 Python 런타임과 소스 체크아웃으로 실행된다. 앱 데이터 루트의 `models/inpainting/ballons/runtime.json`에서 다음 절대 경로를 읽는다.

```json
{
  "python": "/path/to/venv/bin/python",
  "source": "/path/to/BallonsTranslator",
  "weights": "/path/to/checkpoints",
  "patchMatchLibraries": "/path/to/patchmatch/lib"
}
```

- 소스는 [BallonsTranslator의 검증한 커밋](https://github.com/dmMaze/BallonsTranslator/tree/820ebb518f27399dd8644ee9763ff979caf282c1)을 사용한다.
- Python 환경에는 NumPy, OpenCV, PyTorch, Pillow가 필요하다. LaMa 두 모델은 Apple Silicon에서 MPS를 사용할 수 있으면 MPS로 실행한다. PatchMatch는 CPU로 실행한다.
- [공식 모델 저장소](https://huggingface.co/dreMaz/AnimeMangaInpainting)의 `lama_large_512px.ckpt`, `lama_mpe.ckpt`를 `weights` 경로에 둔다. SHA-256은 작업자 시작 시 검증된다.
- `patchMatchLibraries`는 선택 사항이며 기본값은 소스의 `data/libs` 경로다. [공식 PatchMatch 릴리스](https://github.com/dmMaze/PyPatchMatchInpaint/releases/tag/v1.0)의 현재 운영체제·아키텍처용 라이브러리와 의존성이 필요하다.

에디터의 **사각형 글자 마스크**로 글자 주변을 드래그하면 해당 영역의 검출 마스크가 미리보기에 추가된다. **마스크 인페인팅**을 실행하면 기존 마스크 파일과 인페인팅 저장 경로로 결과가 저장된다.

## 자동 마스크 검출

**설정 → 이미지 → 기본 원문 제거 → 자동 마스크 검출**에서 당근, Ballons CTD, 혼합을 선택한다. 당근이 기본값이다. 마스크 선택은 로컬 자동 인페인팅에 적용된다.

- **당근**은 기존 글자 영역과 마스크 검출을 사용한다.
- **Ballons CTD**는 원본 페이지의 검출 마스크를 저장된 OCR 영역에 제한한다. 마스크가 없는 대상은 미완료로 보고한다.
- **혼합**은 CTD와 당근의 검출 획이 충분히 겹칠 때 두 마스크를 결합한다. CTD의 보조 검출에서 기존 획과 충분히 겹치는 성분을 찾아 누락된 부분을 보강한다. 그림 위 글자 주변에서 밝은 외곽선이 확인되면 글자와 외곽선만 마스킹한다. 근거가 약한 영역은 기존 당근 마스크를 사용한다. 새로 추가되는 픽셀은 저장된 OCR 영역 안으로 제한한다.

CTD에는 `weights` 아래의 [공식 ONNX 가중치](https://huggingface.co/dreMaz/mit_models/blob/main/comictextdetector.pt.onnx)와 Ballons CTD의 Python 의존성이 필요하다. 별도 디렉터리에 설치한 의존성은 런타임 파일의 선택적 `ctdPythonPackages`에 절대 경로로 지정한다. CTD 작업자는 가중치의 SHA-256을 확인하고 CPU에서 실행한다.

## Qwen 2511

Apple Silicon에서 **설정 → 이미지 → 기본 원문 제거 → Qwen 2511 · 혼합**을 선택하면 자동 인페인팅에 혼합 마스크를 적용한다. 에디터에서 직접 지정한 마스크로도 Qwen 인페인팅을 실행할 수 있다. 결과는 지정된 마스크 안에 합성한다.

앱 데이터 루트의 `models/inpainting/qwen-image-edit-2511/runtime.json`에 준비된 MLX 런타임의 절대 경로를 지정한다.

```json
{ "root": "/path/to/qwen-image-edit-2511" }
```

런타임 루트의 `venv`에 `mlx-gen==0.38.0`과 `pillow==12.1.1`을 설치한다. [MLX 4비트 가중치](https://huggingface.co/AbstractFramework/qwen-image-edit-2511-4bit/tree/dbc6d597c1316fc34c0f7726904121a284a69c0b)는 `models/qwen-image-edit-2511-4bit`에, [Lightning 어댑터](https://huggingface.co/lightx2v/Qwen-Image-Edit-2511-Lightning/tree/107d238d68b8387e32843d0b4a2e24ceb0d3ad86)의 `Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors`는 `models/lightning`에 둔다. 자동 마스크에 사용할 CTD 런타임도 위 설정에 따라 준비한다.
