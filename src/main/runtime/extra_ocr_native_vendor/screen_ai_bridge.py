"""Skia/Screen AI ctypes bridge adapted from BallonsTranslator; see NOTICE.md."""
import ctypes
import os
import threading
from pathlib import Path

from .chrome_screen_ai_pb2 import VisualAnnotation


class SkColorInfo(ctypes.Structure):
    _fields_ = [('colorSpace', ctypes.c_void_p), ('colorType', ctypes.c_int32), ('alphaType', ctypes.c_int32)]


class SkISize(ctypes.Structure):
    _fields_ = [('width', ctypes.c_int32), ('height', ctypes.c_int32)]


class SkImageInfo(ctypes.Structure):
    _fields_ = [('colorInfo', SkColorInfo), ('dimensions', SkISize)]


class SkPixmap(ctypes.Structure):
    _fields_ = [('pixels', ctypes.c_void_p), ('rowBytes', ctypes.c_size_t), ('info', SkImageInfo)]


class SkBitmap(ctypes.Structure):
    _fields_ = [('pixelRef', ctypes.c_void_p), ('pixmap', SkPixmap), ('flags', ctypes.c_uint32)]


class ScreenAIRecognizer:
    def __init__(self, resource_dir):
        self.resource_dir = Path(resource_dir).resolve()
        self._lock = threading.Lock()
        self._lib = ctypes.CDLL(str(self.resource_dir / 'libchromescreenai.so'),
                                mode=getattr(os, 'RTLD_LAZY', ctypes.DEFAULT_MODE))
        self._lib.SetFileContentFunctions.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        self._lib.SetFileContentFunctions.restype = None
        self._lib.InitOCRUsingCallback.argtypes = []
        self._lib.InitOCRUsingCallback.restype = ctypes.c_bool
        self._lib.SetOCRLightMode.argtypes = [ctypes.c_bool]
        self._lib.SetOCRLightMode.restype = None
        self._lib.GetMaxImageDimension.argtypes = []
        self._lib.GetMaxImageDimension.restype = ctypes.c_uint32
        self._lib.PerformOCR.argtypes = [ctypes.POINTER(SkBitmap), ctypes.POINTER(ctypes.c_uint32)]
        self._lib.PerformOCR.restype = ctypes.c_void_p
        self._lib.FreeLibraryAllocatedCharArray.argtypes = [ctypes.c_void_p]
        self._lib.FreeLibraryAllocatedCharArray.restype = None
        self._lib.GetLibraryVersion.argtypes = [ctypes.POINTER(ctypes.c_uint32), ctypes.POINTER(ctypes.c_uint32)]
        self._lib.GetLibraryVersion.restype = None
        self.callback_error = None
        self._bind_callbacks()
        if not self._lib.InitOCRUsingCallback():
            raise RuntimeError(f'Screen AI initialization failed: {self.callback_error or "native runtime"}')
        self._lib.SetOCRLightMode(False)
        self.max_dimension = int(self._lib.GetMaxImageDimension())
        if self.max_dimension < 1:
            raise RuntimeError('Screen AI returned invalid image dimension limit')
        major, minor = ctypes.c_uint32(), ctypes.c_uint32()
        self._lib.GetLibraryVersion(ctypes.byref(major), ctypes.byref(minor))
        self.identity = {'engine': 'google_screen_ai_ocr', 'backend': 'Screen AI',
                         'version': f'{major.value}.{minor.value}', 'device': 'native-cpu',
                         'lightMode': False}

    def _resource(self, raw):
        target = (self.resource_dir / raw.decode('utf-8')).resolve()
        if not target.is_relative_to(self.resource_dir):
            raise ValueError('Screen AI callback requested a path outside resources')
        return target

    def _bind_callbacks(self):
        @ctypes.CFUNCTYPE(ctypes.c_uint32, ctypes.c_char_p)
        def size(raw):
            try:
                target = self._resource(raw)
                return target.stat().st_size if target.is_file() else 0
            except Exception as error:
                self.callback_error = str(error)
                return 0

        @ctypes.CFUNCTYPE(None, ctypes.c_char_p, ctypes.c_uint32, ctypes.c_void_p)
        def read(raw, count, destination):
            try:
                with self._resource(raw).open('rb') as handle:
                    data = handle.read(count)
                if len(data) != count:
                    raise RuntimeError('Short Screen AI resource read')
                ctypes.memmove(destination, data, count)
            except Exception as error:
                self.callback_error = str(error)
                ctypes.memset(destination, 0, count)

        self._size_callback, self._read_callback = size, read
        self._lib.SetFileContentFunctions(size, read)

    def __call__(self, image):
        from PIL import Image
        with self._lock:
            width, height = image.size
            if max(width, height) > self.max_dimension:
                ratio = self.max_dimension / max(width, height)
                image = image.resize((max(1, int(width * ratio)), max(1, int(height * ratio))),
                                     Image.Resampling.LANCZOS)
            width, height = image.size
            pixels = ctypes.create_string_buffer(image.convert('RGBA').tobytes())
            bitmap = SkBitmap()
            bitmap.pixmap.pixels = ctypes.cast(pixels, ctypes.c_void_p)
            bitmap.pixmap.rowBytes = width * 4
            bitmap.pixmap.info.colorInfo.colorType = 4
            bitmap.pixmap.info.colorInfo.alphaType = 1
            bitmap.pixmap.info.dimensions.width = width
            bitmap.pixmap.info.dimensions.height = height
            length = ctypes.c_uint32()
            output = self._lib.PerformOCR(ctypes.byref(bitmap), ctypes.byref(length))
            if not output:
                raise RuntimeError('Screen AI returned a null recognition result')
            try:
                result = VisualAnnotation()
                result.ParseFromString(ctypes.string_at(output, length.value))
                return '\n'.join(line.utf8_string.strip() for line in result.lines if line.utf8_string.strip())
            finally:
                self._lib.FreeLibraryAllocatedCharArray(output)
