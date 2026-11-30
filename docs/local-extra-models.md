# 선택형 로컬 OCR 및 인페인팅 모델

기존 기본 모델, Paddle, FLUX.2 설정은 그대로 유지됩니다. 아래 모델은 앱에 선택지와 로컬 실행 어댑터만 포함됩니다. Python 런타임과 가중치는 자동으로 설치·다운로드하지 않으며, 앱의 기존 데이터 폴더 안에 `runtime.json`을 만들어 별도로 준비한 로컬 자산을 연결합니다. 예시의 경로는 모두 절대 경로로 바꿉니다. Python은 Apple Silicon에서 arm64 Python 3.11 및 모델별 가상 환경을 권장합니다.

## OCR

기본 경로는 `<dataRoot>/ocr-runtime/extra-ocr-v1/<모델 ID>/runtime.json`입니다. OCR 런타임 경로를 별도로 바꿨다면 `ocr-runtime` 대신 그 경로를 사용하세요.

```json
{"python":"/abs/venv/bin/python","root":"/abs/model-checkout"}
```

- `manga_ocr_nar_small`: [manga-ocr-nar-small 1.1.0](https://huggingface.co/muscgab/manga-ocr-nar-small/tree/81ff4f3313263d1da349946a9dd20d14e0fb0e66) 체크아웃 루트. macOS 15 이상 Apple Silicon에서는 Core ML 자산과 `numpy`, `Pillow`, `pyobjc-framework-CoreML`을 사용합니다. 다른 환경에서는 ONNX 자산과 `onnxruntime`이 필요합니다. 일본어 크롭용입니다. 코드 Apache 2.0, 가중치 CC BY-NC-SA 4.0; 상업적 사용용으로 포함하거나 배포하지 마세요.
- `baberu_ocr`: [Baberu OCR 1.2](https://huggingface.co/genshiai-daichi/baberu-ocr/tree/b9868433dbda3ed9ba1357d008599ff4ada873d5) 체크아웃 루트. `onnx_infer.py`, `onnx/vision_fp16.onnx`, INT8 prefill/step 디코더와 `tokenizer/` 자산을 그대로 유지합니다. `numpy`, `Pillow`, `onnxruntime` 필요. CPU ONNX, 일본어·중국어·영어 크롭용, Apache 2.0.

두 모델 모두 앱의 기존 영역 검출을 사용하며 페이지 전체 검출기를 대체하지 않습니다. 개발/터미널 실행 시에는 `MGT_LOCAL_OCR_PYTHON`과 `MGT_NAR_SMALL_ROOT` 또는 `MGT_BABERU_OCR_ROOT`로 파일의 값을 덮어쓸 수도 있습니다.

## 인페인팅

설정 경로는 `<dataRoot>/models/inpainting/<모델 ID>/runtime.json`입니다. 모든 모델은 앱의 지우기 마스크와 원본 알파를 사용하고 마스크 바깥 원본을 유지합니다.

- **MI-GAN**: `mi-gan`. `numpy`, `Pillow`, `onnxruntime` 필요. [공식 migan_pipeline_v2.onnx](https://huggingface.co/andraniksargsyan/migan/blob/main/migan_pipeline_v2.onnx) 사용. SHA-256을 확인하며 CPU로 실행합니다.

  ```json
  {"model":"mi-gan","python":"/abs/venv/bin/python","weights":"/abs/migan_pipeline_v2.onnx"}
  ```

- **ZITS**: `zits`. [IOPaint_MPS의 ZITS 구현](https://github.com/tqch/IOPaint_MPS/blob/7954cb28fa192e4be26669069c088529e39275c6/iopaint/model/zits.py)을 설치한 로컬 Python 환경이 필요합니다. `weights` 폴더 안에 `zits-inpaint-0717.pt`, `zits-edge-line-0717.pt`, `zits-structure-upsample-0717.pt`, `zits-wireframe-0717.pt`를 둡니다. 기본은 CPU이며 `mps`는 실험 옵션입니다. 해당 장치가 없거나 IOPaint가 CPU로 바꾸면 조용히 대체하지 않고 알립니다. 신뢰하는 공식 자산만 사용하세요.

  ```json
  {"model":"zits","python":"/abs/venv/bin/python","weights":"/abs/zits","device":"cpu"}
  ```

- **FLUX.3 Image Klein**: `flux3-image-klein`. Apple Silicon macOS에서 [FLUX.3 지원 stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp/blob/532d2c15c430a785a712b2d94281f04e733008a4/docs/models/flux3.md)의 Metal 빌드 `sd-cli`, [FLUX.3 Image Klein Q4_K](https://huggingface.co/leejet/flux-3-image-klein-GGUF/tree/57dfa91), [Qwen3-VL-4B-Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF), FLUX.2 호환 VAE(`ae.safetensors`), `numpy`, `Pillow`가 필요합니다. 원 모델/가중치의 접근 및 사용 조건을 확인하세요. 모델 자체가 마스크를 입력받는 방식은 아닙니다. 문맥을 포함한 크롭을 레퍼런스로 편집한 뒤 앱이 마스크 내부만 원본에 합성합니다. 기존 FLUX.2 옵션과 별개입니다.

  ```json
  {"model":"flux3-image-klein","python":"/abs/venv/bin/python","executable":"/abs/sd-cli","diffusionModel":"/abs/flux3-image-klein-Q4_K.gguf","textEncoder":"/abs/Qwen3-VL-4B-Instruct-Q4_K_M.gguf","vae":"/abs/ae.safetensors"}
  ```
