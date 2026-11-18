# Third-party OCR inference code

Source: dmMaze/BallonsTranslator commit 02075ac1397e604f81d9158f660ec4db2669cd06, ballontranslator/modules/ocr/{mit48px.py,mit48px_ctc.py,utils/onnxocr.py}. GPL-3.0; license included.

MIT model architecture originated in zyddnys/manga-image-translator; original source references retained in files. ONNX recognizer credits jingsongliujing/OnnxOCR (Apache-2.0) in source; its license is included alongside the originating manga-image-translator GPL-3.0 license.

Local changes: MIT constructors accept explicit dictionary/model paths, torch.load uses weights_only=True, and UI TextBlock type import is replaced with typing.Any. Inference implementation remains upstream. ONNX source unchanged except this provenance header.
