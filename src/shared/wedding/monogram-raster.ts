import type { LibraryArtwork } from './monogram-library';

export type Format = 'svg' | 'png' | 'jpg';
export const rasterSizes = [1024, 2400, 3600] as const;
export type RasterSize = (typeof rasterSizes)[number];
const mimeTypes = { png: 'image/png', jpg: 'image/jpeg' } as const;

export function exportDimensions(
  crop: LibraryArtwork['crop'],
  size: RasterSize
) {
  const [, , w, h] = crop;
  const factor = size / Math.max(w, h);
  return [Math.round(w * factor), Math.round(h * factor)] as const;
}
// For placement on stationery, discard the canvas margin, not the visible mark.
function trimPlacementCanvas(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D
) {
  const { width, height } = canvas;
  const pixels = context.getImageData(0, 0, width, height).data;
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] < 16) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left || bottom < top) return canvas;
  const pad = Math.ceil(Math.max(right - left, bottom - top) * 0.035);
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  right = Math.min(width - 1, right + pad);
  bottom = Math.min(height - 1, bottom + pad);
  const output = document.createElement('canvas');
  output.width = right - left + 1;
  output.height = bottom - top + 1;
  const draw = output.getContext('2d');
  if (!draw) return canvas;
  draw.drawImage(
    canvas,
    left,
    top,
    output.width,
    output.height,
    0,
    0,
    output.width,
    output.height
  );
  return output;
}

export async function createDownload(
  svg: string,
  data: LibraryArtwork,
  format: Format,
  size: RasterSize,
  tint?: string,
  transparent = false,
  trimForPlacement = false
) {
  const vector = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  if (format === 'svg') return vector;
  const url = URL.createObjectURL(vector);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const [, , w, h] = data.crop;
    const [width, height] = exportDimensions(data.crop, size);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image export unavailable');
    const bitmap = data.bitmapOrnament;
    if (!transparent && (bitmap || format === 'jpg')) {
      context.fillStyle = data.paper;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    if (bitmap) {
      const [left, top] = data.crop;
      const ornament = new Image();
      ornament.src = bitmap.src;
      await ornament.decode();
      let layer: HTMLCanvasElement | HTMLImageElement = ornament;
      if (tint) {
        const mask = document.createElement('canvas');
        mask.width = ornament.naturalWidth;
        mask.height = ornament.naturalHeight;
        const brush = mask.getContext('2d');
        if (!brush) throw new Error('Ornament export unavailable');
        brush.drawImage(ornament, 0, 0);
        brush.globalCompositeOperation = 'source-in';
        brush.fillStyle = tint;
        brush.fillRect(0, 0, mask.width, mask.height);
        layer = mask;
      }
      context.imageSmoothingQuality = 'high';
      context.drawImage(
        layer,
        ((bitmap.x - left) * canvas.width) / w,
        ((bitmap.y - top) * canvas.height) / h,
        (bitmap.width * canvas.width) / w,
        (bitmap.height * canvas.height) / h
      );
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const output = trimForPlacement
      ? trimPlacementCanvas(canvas, context)
      : canvas;
    const mime = mimeTypes[format];
    return await new Promise<Blob>((resolve, reject) => {
      output.toBlob(
        (blob) =>
          blob?.type === mime
            ? resolve(blob)
            : reject(new Error('Image export failed')),
        mime,
        format === 'jpg' ? 0.92 : undefined
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
