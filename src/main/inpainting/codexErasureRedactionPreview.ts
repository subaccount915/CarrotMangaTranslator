import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PNG } from "pngjs";
import type { PixelRect } from "./maskGeometry";
import { assertCodexCropGeometry } from "./codexErasureVariants";

const coverageFile = "redaction-coverage.png";
const pixelsFile = "unrestored-pixels.png";

export async function writeCodexRedactionPreview(
  directory: string,
  patch: { coverage: PNG; pixels: PNG },
) {
  await writeFile(
    join(directory, coverageFile),
    PNG.sync.write(patch.coverage),
    { mode: 0o600 },
  );
  await writeFile(join(directory, pixelsFile), PNG.sync.write(patch.pixels), {
    mode: 0o600,
  });
}

/** Coverage is separate from color so even a fully transparent return is preserved exactly. */
export async function overlayCodexRedactionPreview(
  directory: string,
  working: PNG,
  rect: PixelRect,
) {
  const [coverage, pixels] = await Promise.all(
    [coverageFile, pixelsFile].map(async (file) =>
      PNG.sync.read(await readFile(join(directory, file))),
    ),
  );
  assertCodexCropGeometry(working, coverage, rect);
  assertCodexCropGeometry(working, pixels, rect);
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const offset = (y * rect.w + x) * 4;
      if (coverage.data[offset + 3]) {
        const destination = ((rect.y + y) * working.width + rect.x + x) * 4;
        pixels.data.copy(working.data, destination, offset, offset + 4);
      }
    }
  }
}
