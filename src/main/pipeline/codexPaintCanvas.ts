import { PNG } from "pngjs";

type Size = { width: number; height: number };

const longSide = 1536;
const shortSide = 1024;

export function fitsCodexPaintCanvas(width: number, height: number) {
  return (
    Math.max(width, height) <= longSide && Math.min(width, height) <= shortSide
  );
}

export function planCodexPaintCanvas(native: Size, fixedCanvas: boolean) {
  const { width, height } = native;
  if (fixedCanvas && !fitsCodexPaintCanvas(width, height))
    throw new Error("Codex 작업 영역을 원본 픽셀 크기의 타일로 나눠 주세요.");
  const canvas = fixedCanvas
    ? width >= height
      ? { width: longSide, height: shortSide }
      : { width: shortSide, height: longSide }
    : native;
  return {
    native,
    canvas,
    x: Math.floor((canvas.width - width) / 2),
    y: Math.floor((canvas.height - height) / 2),
  };
}
export type CodexPaintCanvas = ReturnType<typeof planCodexPaintCanvas>;

export function frameCodexPaintImage(
  image: PNG,
  layout: CodexPaintCanvas,
  gray: number,
) {
  if (
    image.width !== layout.native.width ||
    image.height !== layout.native.height
  )
    throw new Error("Codex 원본과 마스크의 픽셀 크기가 다릅니다.");
  if (
    image.width === layout.canvas.width &&
    image.height === layout.canvas.height
  )
    return image;
  const output = new PNG({ ...layout.canvas });
  output.data.fill(gray);
  for (let i = 3; i < output.data.length; i += 4) output.data[i] = 255;
  PNG.bitblt(
    image,
    output,
    0,
    0,
    image.width,
    image.height,
    layout.x,
    layout.y,
  );
  return output;
}

export function readCodexPaintSize(bytes: Buffer) {
  if (
    bytes.length < 24 ||
    bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString("ascii", 12, 16) !== "IHDR"
  )
    throw new Error("Codex가 반환한 PNG의 픽셀 크기를 확인할 수 없습니다.");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}
export function unwrapCodexPaintImage(
  bytes: Buffer,
  layout: CodexPaintCanvas,
  size: Size,
) {
  const { native, canvas, x, y } = layout;
  if (size.width !== canvas.width || size.height !== canvas.height)
    throw new Error(
      `Codex 이미지 크기가 요청과 다릅니다 (요청 ${canvas.width}×${canvas.height}px, 반환 ${size.width}×${size.height}px). 원본 픽셀에 맞춰 합성할 수 없습니다.`,
    );
  if (native.width === canvas.width && native.height === canvas.height)
    return bytes;
  const crop = new PNG({ ...native });
  PNG.bitblt(
    PNG.sync.read(bytes),
    crop,
    x,
    y,
    native.width,
    native.height,
    0,
    0,
  );
  return PNG.sync.write(crop);
}

export function codexPaintPixelInstructions({
  native,
  canvas,
  x,
  y,
}: CodexPaintCanvas) {
  return `\nReturn one PNG exactly ${canvas.width} pixels wide and ${canvas.height} pixels high. Use that exact tool size. The source raster is ${native.width} pixels wide and ${native.height} pixels high, at (x=${x}, y=${y}) on this same canvas in all inputs. Keep it there at 1:1 scale. Keep any existing gray margin unchanged. Do not resize, resample, zoom, crop, reframe or change the canvas dimensions.`;
}
