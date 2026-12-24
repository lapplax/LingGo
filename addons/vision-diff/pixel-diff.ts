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
 * 支持 `compressionLevel`（默认 1，快速编码）与 `emitDiffImage`（默认 true；仅需数值指标时可设为 false 跳过 PNG 编码）。
 */
export async function runPixelmatchOnBuffers(params: {
  baselineBuf: Buffer;
  actualBuf: Buffer;
  threshold?: number;
  includeAA?: boolean;
  compressionLevel?: number;
  emitDiffImage?: boolean;
}): Promise<PixelDiffResult> {
  const compressionLevel = params.compressionLevel ?? 1;
  const emitDiffImage = params.emitDiffImage ?? true;

  // 单遍解码 baselineBuf，直接拿到 RGBA 像素和原始宽高（省掉独立 metadata() 解码）
  const baseRaw = await sharp(params.baselineBuf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = baseRaw.info.width || 1920;
  const height = baseRaw.info.height || 1080;
  const baseRgba = baseRaw.data;

  // 解码 actualBuf；仅当尺寸不一致时再缩放对齐
  let actualRaw = await sharp(params.actualBuf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (actualRaw.info.width !== width || actualRaw.info.height !== height) {
    actualRaw = await sharp(params.actualBuf)
      .ensureAlpha()
      .resize(width, height, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });
  }
  const actualRgba = actualRaw.data;
  const totalPixels = width * height;

  // 零差异帧快速短路：避免遍历全部像素执行 pixelmatch
  if (baseRgba.equals(actualRgba)) {
    const diffPngBuf = emitDiffImage
      ? await sharp(Buffer.alloc(width * height * 4), {
          raw: { width, height, channels: 4 },
        })
          .png({ compressionLevel })
          .toBuffer()
      : Buffer.alloc(0);
    return {
      width,
      height,
      mismatchPixels: 0,
      totalPixels,
      mismatchPct: 0,
      diffPngBuf,
    };
  }

  const diffRgba = emitDiffImage ? Buffer.allocUnsafe(width * height * 4) : undefined;
  const mismatchPixels = pixelmatch(baseRgba, actualRgba, diffRgba, width, height, {
    threshold: params.threshold ?? 0.14,
    includeAA: params.includeAA ?? false,
  });

  const mismatchPct = Number(((mismatchPixels / Math.max(1, totalPixels)) * 100).toFixed(2));
  const diffPngBuf =
    emitDiffImage && diffRgba
      ? await sharp(diffRgba, {
          raw: { width, height, channels: 4 },
        })
          .png({ compressionLevel })
          .toBuffer()
      : Buffer.alloc(0);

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
