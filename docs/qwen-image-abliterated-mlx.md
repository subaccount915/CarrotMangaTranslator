# Qwen Image Edit의 검열 제거 텍스트 인코더

Apple Silicon 인페인팅에는 Qwen-Image-Edit-2511 기본 모델과 검열 제거
텍스트 인코더 모델이 별도 선택지로 제공된다. 검열 제거 선택지는 기존 4비트 이미지 모델과
Lightning 어댑터를 유지하면서 Qwen2.5-VL 텍스트 인코더의 언어 가중치에
[huihui-ai/Qwen2.5-VL-7B-Instruct-abliterated](https://huggingface.co/huihui-ai/Qwen2.5-VL-7B-Instruct-abliterated)를 사용한다. 시각 인코더는
기존 모델을 그대로 보존한다. 이는 이미지 모델 전체를 새로 학습한 버전이 아니며,
모든 거절이나 생성 결과의 품질을 보장하지 않는다.

원본 모델과 별도로 준비하려면 Qwen 런타임의 Python에서 다음을 실행한다.
다운로드에는 외장 SSD의 충분한 여유 공간과 인터넷 연결이 필요하다.

```sh
<QWEN_RUNTIME_ROOT>/venv/bin/python scripts/prepare-qwen-abliterated-encoder.py <QWEN_RUNTIME_ROOT>
```

스크립트는 고정된 Hugging Face revision의 원본 4개 파일을 SHA-256으로
검증하고, 기존 텍스트 인코더의 텐서 구성·형식과 일치하는 MLX 4비트 파일을
새 경로 `models/qwen-image-edit-2511-abliterated-4bit`에 만든다. 변환 결과의
SHA-256과 출처는 해당 경로의 `abliterated-encoder-manifest.json`에 남긴다.
기존 이미지 모델의 transformer·VAE·tokenizer는 심볼릭 링크로 재사용한다.
모델 경로에 이미 결과나 staging이 있으면 덮어쓰지 않고 중단한다.

검열 제거 모델이 없거나 manifest가 올바르지 않으면 해당 선택지는 기본 모델로
자동 전환하지 않고 오류를 표시한다. 기본 선택지는 기존 모델을 그대로 사용한다.
이 기능은 원본 이미지와 보관함 데이터를
변경하지 않으며, 기존 모델 디렉터리도 보존한다.
