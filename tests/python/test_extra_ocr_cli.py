import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from PIL import Image

spec = importlib.util.spec_from_file_location('extra_ocr_cli', Path(__file__).parents[2] / 'src/main/runtime/extra-ocr.py')
cli = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cli)


class ExtraOcrCliTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        Image.new('RGB', (100, 100), 'white').save(self.root / 'image.png')
        self.region = dict(id=1, regionId='one', bbox=[10, 10, 80, 90], detectorConfidence=0.9, sourceDetectionIds=['source'])
        self.manifest = dict(schemaVersion='hayai-dialogue-effect-separated-v1', width=100, height=100,
                             dialogueRegions=[self.region], effectRegions=[])
        self.item = dict(image=str(self.root/'image.png'), regions=str(self.root/'regions.json'), output=str(self.root/'output.json'))

    def tearDown(self):
        self.tmp.cleanup()

    def run_page(self, recognize):
        (self.root/'regions.json').write_text(json.dumps(self.manifest))
        return cli.process_page(self.item, recognize, 'manga_ocr')

    def test_segment_order_and_original_geometry_are_preserved(self):
        self.region['recognitionBboxes'] = [[50,10,80,90], [10,10,40,90]]
        values = iter(['右', '左'])
        result = self.run_page(lambda image: next(values))
        item = result['items'][0]
        self.assertEqual(item['ocrText'], '右\n左')
        self.assertEqual((item['x1'],item['y1'],item['x2'],item['y2']), (10,10,80,90))
        self.assertEqual(item['recognitionSegments'][0]['x1'], 50)
        self.assertTrue(item['geometryLocked'])

    def test_failure_does_not_replace_prior_output(self):
        target = self.root/'output.json'
        target.write_text('existing')
        def fail(image):
            raise RuntimeError('engine failed')
        with self.assertRaisesRegex(RuntimeError, 'engine failed'):
            self.run_page(fail)
        self.assertEqual(target.read_text(), 'existing')

    def test_out_of_bounds_rejected_before_inference(self):
        self.region['bbox'] = [-1,0,50,50]
        with self.assertRaisesRegex(ValueError, 'Invalid OCR region'):
            self.run_page(lambda image: self.fail('must not infer'))

    def test_neighbor_segments_rejected_before_inference(self):
        self.region['recognitionBboxes'] = [[0,10,30,90], [50,10,80,90]]
        with self.assertRaisesRegex(ValueError, 'escapes'):
            self.run_page(lambda image: self.fail('must not infer'))

    def test_empty_text_keeps_region(self):
        result = self.run_page(lambda image: '')
        self.assertEqual(len(result['items']), 1)
        self.assertEqual(result['items'][0]['ocrText'], '')

    def test_dimensions_must_match(self):
        self.manifest['width'] = 101
        with self.assertRaisesRegex(ValueError, 'dimensions'):
            self.run_page(lambda image: '')


if __name__ == '__main__':
    unittest.main()
