import pixelmatch from 'pixelmatch';
import sharp from 'sharp';

export interface RectPx {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PixelDiffResult {
  width: number;
  height: number;
  mismatchPixels: number;
  totalPixels: number;
  mismatchPct: number;
  diffPngBuf: Buffer;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * 对比两张图片 Buffer 的像素差异，输出差异像素数、差异百分比以及红底高亮差异 PNG。
 * 若两张图尺寸不同，会以基准图（baselineBuf）尺寸为准自动缩放对齐后再比对。
 */
export async function runPixelmatchOnBuffers(params: {
  baselineBuf: Buffer;
  actualBuf: Buffer;
  threshold?: number;
  includeAA?: boolean;
}): Promise<PixelDiffResult> {
  const baseMeta = await sharp(params.baselineBuf).metadata();
  const width = baseMeta.width ?? 1920;
  const height = baseMeta.height ?? 1080;

  const [baseRgba, actualRgba] = await Promise.all([
    sharp(params.baselineBuf).ensureAlpha().resize(width, height, { fit: 'fill' }).raw().toBuffer(),
    sharp(params.actualBuf).ensureAlpha().resize(width, height, { fit: 'fill' }).raw().toBuffer(),
  ]);

  const diffRgba = Buffer.alloc(width * height * 4);
  const mismatchPixels = pixelmatch(baseRgba, actualRgba, diffRgba, width, height, {
    threshold: params.threshold ?? 0.14,
    includeAA: params.includeAA ?? false,
  });

  const totalPixels = width * height;
  const mismatchPct = Number(((mismatchPixels / Math.max(1, totalPixels)) * 100).toFixed(2));
  const diffPngBuf = await sharp(diffRgba, {
    raw: { width, height, channels: 4 },
  })
    .png({ compressionLevel: 8 })
    .toBuffer();

  return { width, height, mismatchPixels, totalPixels, mismatchPct, diffPngBuf };
}

/**
 * 计算带透明边 PNG 切图的“可见非透明内容”精确包围盒（去掉四周透明留白）。
 */
export async function computeVisibleTrimBox(
  sliceBuf: Buffer,
  fullBoxPx: RectPx
): Promise<RectPx | null> {
  try {
    const trimmed = await sharp(sliceBuf)
      .ensureAlpha()
      .trim()
      .toBuffer({ resolveWithObject: true });
    const offL = Math.max(0, Math.abs(trimmed.info.trimOffsetLeft ?? 0));
    const offT = Math.max(0, Math.abs(trimmed.info.trimOffsetTop ?? 0));
    return {
      left: round2(fullBoxPx.left + offL),
      top: round2(fullBoxPx.top + offT),
      width: trimmed.info.width,
      height: trimmed.info.height,
    };
  } catch {
    return null;
  }
}
