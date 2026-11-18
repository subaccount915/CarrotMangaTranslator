"""Dense paragraph routing must not split ordinary vertical manga dialogue."""
import sys
from pathlib import Path
import unittest

from PIL import Image, ImageDraw, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'src/main/runtime'))
from dense_horizontal_ocr import dense_horizontal_line_boxes, dense_horizontal_crops


def paragraph(scale=1, background=255, foreground=30, rows=12):
    image = Image.new('RGB', (200, 420), (background,) * 3)
    draw = ImageDraw.Draw(image)
    for line in range(rows):
        y = 10 + line * 32
        for x in range(10, 180, 20):
            draw.rectangle((x, y, x + 13, y + 20), outline=(foreground,) * 3, width=2)
            draw.line((x, y + 10, x + 13, y + 10), fill=(foreground,) * 3, width=2)
    return image.resize((int(image.width * scale), int(image.height * scale)), Image.Resampling.NEAREST)


class DenseHorizontalOcr(unittest.TestCase):
    def test_dense_paragraph_scales_without_page_coordinates(self):
        for scale in (0.5, 1, 2):
            image = paragraph(scale)
            boxes = dense_horizontal_line_boxes(image)
            self.assertEqual(len(boxes), 12)
            self.assertTrue(all(boxes[i][3] <= boxes[i + 1][1] for i in range(11)))
            self.assertTrue(all(0 <= b[1] < b[3] <= image.height for b in boxes))

    def test_translation_padding_does_not_change_row_count(self):
        shifted = ImageOps.expand(paragraph(), border=(35, 47, 20, 15), fill='white')
        self.assertEqual(len(dense_horizontal_line_boxes(shifted)), 12)

    def test_cream_and_dark_paper(self):
        for background, foreground in ((220, 70), (30, 220)):
            self.assertEqual(len(dense_horizontal_line_boxes(paragraph(background=background, foreground=foreground))), 12)

    def test_dark_paper_with_production_white_transport_padding(self):
        image = ImageOps.expand(paragraph(background=30, foreground=220), border=16, fill="white")
        self.assertEqual(len(dense_horizontal_line_boxes(image)), 12)

    def test_sparse_dialogue_keeps_original_crop(self):
        self.assertEqual(dense_horizontal_line_boxes(paragraph(rows=4)), [])

    def test_vertical_character_columns_are_not_horizontal_lines(self):
        image = Image.new('RGB', (70, 420), 'white')
        draw = ImageDraw.Draw(image)
        for y in range(10, 390, 32):
            draw.rectangle((20, y, 40, y + 20), outline='black', width=2)
        self.assertEqual(dense_horizontal_line_boxes(image), [])

    def test_multiple_vertical_columns_keep_reading_order(self):
        image = Image.new('RGB', (200, 420), 'white')
        draw = ImageDraw.Draw(image)
        for spacing in (31, 70):
            image = Image.new('RGB', (240, 420), 'white')
            draw = ImageDraw.Draw(image)
            for y in range(10, 390, 32):
                for x in range(10, 220, spacing):
                    draw.rectangle((x, y, x + 20, y + 20), outline='black', width=2)
            self.assertEqual(dense_horizontal_line_boxes(image), [])

    def test_empty_or_textured_background_abstains(self):
        for color in ('white', 'black'):
            self.assertEqual(dense_horizontal_line_boxes(Image.new('RGB', (200, 420), color)), [])
        image = Image.new('RGB', (200, 420), 'white')
        draw = ImageDraw.Draw(image)
        for y in range(0, 420, 8):
            for x in range(0, 200, 8):
                if (x // 8 + y // 8) % 2:
                    draw.rectangle((x, y, x + 7, y + 7), fill='black')
        self.assertEqual(dense_horizontal_line_boxes(image), [])

    def test_horizontal_decorative_bars_are_not_text(self):
        image = Image.new('RGB', (200, 420), 'white')
        draw = ImageDraw.Draw(image)
        for y in range(10, 390, 32):
            draw.rectangle((10, y, 180, y + 10), fill='black')
        self.assertEqual(dense_horizontal_line_boxes(image), [])

    def test_line_crop_keeps_source_pixels_with_model_padding(self):
        image = paragraph()
        boxes = dense_horizontal_line_boxes(image)
        crops = dense_horizontal_crops(image)
        self.assertEqual(len(crops), len(boxes))
        for crop, box in zip(crops, boxes):
            import numpy as np
            original_ink = np.any(np.asarray(image.crop(box)) != 255, axis=2).sum()
            actual_ink = np.any(np.asarray(crop) != 255, axis=2).sum()
            self.assertEqual(actual_ink, original_ink)
            self.assertEqual(crop.getpixel((0, 0)), (255, 255, 255))

    def test_existing_model_padding_is_not_doubled(self):
        image = ImageOps.expand(paragraph(), border=16, fill="white")
        crop = dense_horizontal_crops(image)[0]
        self.assertEqual(crop.width, image.width)

    def test_production_batch_keeps_one_result_per_original_block(self):
        import ast
        path = Path(__file__).resolve().parents[2] / "src/main/runtime/hayai-bboxes.py"
        tree = ast.parse(path.read_text())
        node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "recognize_batch")
        module = ast.Module(body=[ast.ImportFrom(module="__future__", names=[ast.alias(name="annotations")], level=0), node], type_ignores=[])
        ast.fix_missing_locations(module)
        calls = []
        def raw(_model, _tokenizer, _processor, _device, crops, **_kwargs):
            calls.append(len(crops))
            return ["text" for _ in crops]
        namespace = {"_recognize_batch_raw": raw}
        exec(compile(module, str(path), "exec"), namespace)
        image = paragraph()
        original = image.tobytes()
        result = namespace["recognize_batch"](None, None, None, None,
            [image, Image.new("RGB", (100, 100), "white")],
            max_new_tokens=128, max_num_patches=256)
        self.assertEqual(len(result), 2)
        self.assertEqual(len(result[0].splitlines()), 12)
        self.assertEqual(result[1], "text")
        self.assertTrue(all(count == 1 for count in calls))
        self.assertEqual(image.tobytes(), original)

    def test_short_internal_blank_row_is_not_a_new_line(self):
        image = paragraph()
        draw = ImageDraw.Draw(image)
        draw.rectangle((0, 15, 199, 16), fill='white')
        self.assertEqual(len(dense_horizontal_line_boxes(image)), 12)


if __name__ == '__main__':
    unittest.main()
