import sharp from 'sharp';

export interface MatchedRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SliceMatchResult {
  url: string;
  matched: boolean;
  confidence: number;
  mad: number;
  naturalSize: { width: number; height: number };
  boxPx: MatchedRect;
  rectInReferencePct: MatchedRect;
  rectInAnchorPct?: MatchedRect;
}

export interface RawImage {
  width: number;
  height: number;
  data: Buffer; // RGBA, 4 bytes per pixel
}

async function decodeRgba(buf: Buffer, resizeWidth?: number, resizeHeight?: number): Promise<RawImage> {
  let pipe = sharp(buf).ensureAlpha();
  if (resizeWidth && resizeHeight) {
    pipe = pipe.resize(resizeWidth, resizeHeight, { fit: 'fill' });
  }
  const { data, info } = await pipe.raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

async function resizeRgba(img: RawImage, resizeWidth: number, resizeHeight: number): Promise<RawImage> {
  if (img.width === resizeWidth && img.height === resizeHeight) {
    return img;
  }
  const { data, info } = await sharp(img.data, {
    raw: { width: img.width, height: img.height, channels: 4 },
  })
    .resize(resizeWidth, resizeHeight, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/**
 * Zero-PNG-roundtrip RGBA sub-rectangle crop via row-wise Buffer.copy.
 */
export function cropRgba(
  img: RawImage,
  left: number,
  top: number,
  width: number,
  height: number
): RawImage {
  const x0 = Math.max(0, Math.min(img.width, Math.floor(left)));
  const y0 = Math.max(0, Math.min(img.height, Math.floor(top)));
  const cw = Math.max(0, Math.min(img.width - x0, Math.floor(width)));
  const ch = Math.max(0, Math.min(img.height - y0, Math.floor(height)));
  if (cw === img.width && ch === img.height && x0 === 0 && y0 === 0) {
    return img;
  }
  const out = Buffer.allocUnsafe(cw * ch * 4);
  const srcStride = img.width * 4;
  const dstStride = cw * 4;
  for (let row = 0; row < ch; row++) {
    const srcStart = (y0 + row) * srcStride + x0 * 4;
    img.data.copy(out, row * dstStride, srcStart, srcStart + dstStride);
  }
  return { width: cw, height: ch, data: out };
}

/**
 * Flat Int32Array packed as [dx0, dy0, r0, g0, b0, dx1, ...] to avoid GC and object chasing.
 */
function extractOpaqueSamples(img: RawImage, step: number): Int32Array {
  const { width, height, data } = img;
  const maxPts = Math.ceil(width / step) * Math.ceil(height / step);
  const buf = new Int32Array(maxPts * 5);
  let count = 0;

  for (let y = 0; y < height; y += step) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += step) {
      const idx = (rowOff + x) * 4;
      if (data[idx + 3] >= 180) {
        const base = count * 5;
        buf[base] = x;
        buf[base + 1] = y;
        buf[base + 2] = data[idx];
        buf[base + 3] = data[idx + 1];
        buf[base + 4] = data[idx + 2];
        count++;
      }
    }
  }

  if (count < 12) {
    count = 0;
    for (let y = 0; y < height; y += step) {
      const rowOff = y * width;
      for (let x = 0; x < width; x += step) {
        const idx = (rowOff + x) * 4;
        if (data[idx + 3] >= 40) {
          const base = count * 5;
          buf[base] = x;
          buf[base + 1] = y;
          buf[base + 2] = data[idx];
          buf[base + 3] = data[idx + 1];
          buf[base + 4] = data[idx + 2];
          count++;
        }
      }
    }
  }

  return count === maxPts ? buf : buf.subarray(0, count * 5);
}

function computeMadAt(
  ref: RawImage,
  samples: Int32Array,
  ox: number,
  oy: number,
  earlyAbortSum: number
): number {
  const rw = ref.width;
  const rd = ref.data;
  const len = samples.length;
  let sum = 0;
  for (let i = 0; i < len; i += 5) {
    const idx = ((oy + samples[i + 1]) * rw + (ox + samples[i])) * 4;
    const dr = rd[idx] - samples[i + 2];
    const dg = rd[idx + 1] - samples[i + 3];
    const db = rd[idx + 2] - samples[i + 4];
    sum += (dr < 0 ? -dr : dr) + (dg < 0 ? -dg : dg) + (db < 0 ? -db : db);
    if (sum > earlyAbortSum) return 255;
  }
  return sum / ((len / 5) * 3);
}

function insertPeakSorted(
  peaks: Array<{ x: number; y: number; mad: number }>,
  cand: { x: number; y: number; mad: number },
  limit: number
): void {
  let pos = peaks.length;
  while (pos > 0 && peaks[pos - 1].mad > cand.mad) {
    pos--;
  }
  if (pos >= limit) return;
  if (peaks.length < limit) {
    peaks.push(cand);
  }
  for (let j = peaks.length - 1; j > pos; j--) {
    peaks[j] = peaks[j - 1];
  }
  peaks[pos] = cand;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function rectsOverlapRatio(a: MatchedRect, b: MatchedRect): number {
  const x1 = Math.max(a.left, b.left);
  const y1 = Math.max(a.top, b.top);
  const x2 = Math.min(a.left + a.width, b.left + b.width);
  const y2 = Math.min(a.top + a.height, b.top + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const minArea = Math.min(a.width * a.height, b.width * b.height);
  return minArea > 0 ? inter / minArea : 0;
}

/**
 * Coarse-to-fine alpha-masked template matching:
 * locates `sliceBuf` (or pre-decoded `sliceRgba`) inside `refBuf` (or `refRgba`) with 1-pixel precision,
 * ignoring transparent pixels and avoiding redundant PNG encode/decode roundtrips.
 */
export async function matchSliceInReference(params: {
  refBuf: Buffer;
  refRgba?: RawImage;
  sliceBuf?: Buffer;
  sliceRgba?: RawImage;
  sliceUrl: string;
  searchRegion?: MatchedRect;
  excludeRects?: MatchedRect[];
}): Promise<SliceMatchResult | null> {
  const [fullRef, slice] = await Promise.all([
    params.refRgba ? Promise.resolve(params.refRgba) : decodeRgba(params.refBuf),
    params.sliceRgba
      ? Promise.resolve(params.sliceRgba)
      : params.sliceBuf
        ? decodeRgba(params.sliceBuf)
        : Promise.reject(new Error('matchSliceInReference requires sliceBuf or sliceRgba')),
  ]);

  if (
    slice.width <= 0 ||
    slice.height <= 0 ||
    fullRef.width <= 0 ||
    fullRef.height <= 0 ||
    slice.width > fullRef.width + 8 ||
    slice.height > fullRef.height + 8
  ) {
    return null;
  }

  let offsetX = 0;
  let offsetY = 0;
  let ref = fullRef;

  if (params.searchRegion) {
    const rx0 = Math.max(0, Math.min(fullRef.width - slice.width, Math.floor(params.searchRegion.left)));
    const ry0 = Math.max(0, Math.min(fullRef.height - slice.height, Math.floor(params.searchRegion.top)));
    const rx1 = Math.min(
      fullRef.width,
      Math.max(rx0 + slice.width, Math.ceil(params.searchRegion.left + params.searchRegion.width))
    );
    const ry1 = Math.min(
      fullRef.height,
      Math.max(ry0 + slice.height, Math.ceil(params.searchRegion.top + params.searchRegion.height))
    );
    const rw = rx1 - rx0;
    const rh = ry1 - ry0;
    if (rw >= slice.width && rh >= slice.height && (rw < fullRef.width || rh < fullRef.height)) {
      offsetX = rx0;
      offsetY = ry0;
      ref = cropRgba(fullRef, rx0, ry0, rw, rh);
    }
  }

  const maxOx = Math.max(0, ref.width - slice.width);
  const maxOy = Math.max(0, ref.height - slice.height);
  const excludeRects = params.excludeRects ?? [];
  const isExcludedAtFull = (fullX: number, fullY: number): boolean => {
    if (excludeRects.length === 0) return false;
    const cand: MatchedRect = {
      left: fullX,
      top: fullY,
      width: slice.width,
      height: slice.height,
    };
    return excludeRects.some((ex) => rectsOverlapRatio(cand, ex) > 0.35);
  };

  const minSliceDim = Math.min(slice.width, slice.height);
  const scale =
    minSliceDim < 120
      ? ref.width * ref.height > 600_000
        ? 0.5
        : 1
      : ref.width > 900 && ref.height > 400
        ? 0.25
        : ref.width > 420 && ref.height > 200
          ? 0.5
          : 1;

  let candidates: Array<{ x: number; y: number; mad: number }> = [];

  if (scale < 1 && slice.width * scale >= 12 && slice.height * scale >= 12) {
    const cRefW = Math.max(12, Math.round(ref.width * scale));
    const cRefH = Math.max(12, Math.round(ref.height * scale));
    const cSliceW = Math.min(cRefW, Math.max(6, Math.round(slice.width * scale)));
    const cSliceH = Math.min(cRefH, Math.max(6, Math.round(slice.height * scale)));

    const [cRef, cSlice] = await Promise.all([
      resizeRgba(ref, cRefW, cRefH),
      resizeRgba(slice, cSliceW, cSliceH),
    ]);

    const cStep = cSliceW * cSliceH > 2500 ? 2 : 1;
    const cSamples = extractOpaqueSamples(cSlice, cStep);
    const cSampleCount = cSamples.length / 5;
    if (cSampleCount === 0) return null;

    const cMaxX = Math.max(0, cRef.width - cSlice.width);
    const cMaxY = Math.max(0, cRef.height - cSlice.height);
    const stride = minSliceDim < 120 ? 1 : cMaxX * cMaxY > 50000 ? 2 : 1;

    const peakLimit = 12;
    const topPeaks: Array<{ x: number; y: number; mad: number }> = [];
    for (let y = 0; y <= cMaxY; y += stride) {
      for (let x = 0; x <= cMaxX; x += stride) {
        if (
          excludeRects.length > 0 &&
          isExcludedAtFull(Math.round(x / scale) + offsetX, Math.round(y / scale) + offsetY)
        ) {
          continue;
        }
        const worst = topPeaks.length >= peakLimit ? topPeaks[topPeaks.length - 1].mad : 255;
        const mad = computeMadAt(cRef, cSamples, x, y, worst * cSampleCount * 3 + 1);
        if (topPeaks.length < peakLimit || mad < worst) {
          insertPeakSorted(topPeaks, { x, y, mad }, peakLimit);
        }
      }
    }

    candidates = topPeaks.map((p) => ({
      x: Math.min(maxOx, Math.max(0, Math.round(p.x / scale))),
      y: Math.min(maxOy, Math.max(0, Math.round(p.y / scale))),
      mad: p.mad,
    }));
  } else {
    const sStep = slice.width * slice.height > 4000 ? 3 : slice.width * slice.height > 1500 ? 2 : 1;
    const samples = extractOpaqueSamples(slice, sStep);
    const sampleCount = samples.length / 5;
    if (sampleCount === 0) return null;
    const stride = maxOx * maxOy > 80000 ? 2 : 1;
    const topPeaks: Array<{ x: number; y: number; mad: number }> = [];
    for (let y = 0; y <= maxOy; y += stride) {
      for (let x = 0; x <= maxOx; x += stride) {
        if (excludeRects.length > 0 && isExcludedAtFull(x + offsetX, y + offsetY)) {
          continue;
        }
        const worst = topPeaks.length >= 6 ? topPeaks[topPeaks.length - 1].mad : 255;
        const mad = computeMadAt(ref, samples, x, y, worst * sampleCount * 3 + 1);
        if (topPeaks.length < 6 || mad < worst) {
          insertPeakSorted(topPeaks, { x, y, mad }, 6);
        }
      }
    }
    candidates = topPeaks;
  }

  const fineStep = slice.width * slice.height > 60000 ? 3 : slice.width * slice.height > 25000 ? 2 : 1;
  const fineSamples = extractOpaqueSamples(slice, fineStep);
  const fineSampleCount = fineSamples.length / 5;
  if (fineSampleCount === 0) return null;

  const radius = scale < 1 ? Math.ceil(2 / scale) + 2 : 3;
  let bestX = candidates[0]?.x ?? 0;
  let bestY = candidates[0]?.y ?? 0;
  let bestMad = 255;
  const visited = new Set<number>();

  for (const cand of candidates) {
    const x0 = Math.max(0, cand.x - radius);
    const x1 = Math.min(maxOx, cand.x + radius);
    const y0 = Math.max(0, cand.y - radius);
    const y1 = Math.min(maxOy, cand.y + radius);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (excludeRects.length > 0 && isExcludedAtFull(x + offsetX, y + offsetY)) {
          continue;
        }
        const key = y * (maxOx + 1) + x;
        if (visited.has(key)) continue;
        visited.add(key);
        const mad = computeMadAt(ref, fineSamples, x, y, bestMad * fineSampleCount * 3 + 1);
        if (mad < bestMad) {
          bestMad = mad;
          bestX = x;
          bestY = y;
        }
      }
    }
  }

  const finalX = bestX + offsetX;
  const finalY = bestY + offsetY;
  const confidence = Number(Math.max(0, Math.min(1, 1 - bestMad / 90)).toFixed(3));
  const matched = bestMad <= 42;

  const boxPx: MatchedRect = {
    left: finalX,
    top: finalY,
    width: slice.width,
    height: slice.height,
  };

  const rectInReferencePct: MatchedRect = {
    left: round2((finalX / fullRef.width) * 100),
    top: round2((finalY / fullRef.height) * 100),
    width: round2((slice.width / fullRef.width) * 100),
    height: round2((slice.height / fullRef.height) * 100),
  };

  return {
    url: params.sliceUrl,
    matched,
    confidence,
    mad: Number(bestMad.toFixed(2)),
    naturalSize: { width: slice.width, height: slice.height },
    boxPx,
    rectInReferencePct,
  };
}

export async function matchSlicesBatch(params: {
  refBuf: Buffer;
  anchor?: { url: string; buf: Buffer } | null;
  slices: Array<{ url: string; buf: Buffer }>;
  nonOverlapping?: boolean;
}): Promise<{
  referenceSize: { width: number; height: number };
  anchorMatch: SliceMatchResult | null;
  matches: SliceMatchResult[];
}> {
  const [refRgba, decodedSlices] = await Promise.all([
    decodeRgba(params.refBuf),
    Promise.all(
      params.slices.map(async (s) => {
        try {
          return await decodeRgba(s.buf);
        } catch {
          return null;
        }
      })
    ),
  ]);

  let anchorMatch: SliceMatchResult | null = null;
  let searchRegion: MatchedRect | undefined;
  if (params.anchor) {
    anchorMatch = await matchSliceInReference({
      refBuf: params.refBuf,
      refRgba,
      sliceBuf: params.anchor.buf,
      sliceUrl: params.anchor.url,
    });
    if (anchorMatch && anchorMatch.matched && anchorMatch.boxPx.width > 0 && anchorMatch.boxPx.height > 0) {
      const a = anchorMatch.boxPx;
      const padX = Math.round(a.width * 0.45);
      const padY = Math.round(a.height * 0.45);
      searchRegion = {
        left: Math.max(0, a.left - padX),
        top: Math.max(0, a.top - padY),
        width: Math.min(refRgba.width, a.width + padX * 2),
        height: Math.min(refRgba.height, a.height + padY * 2),
      };
    }
  }

  const attachAnchorPct = (res: SliceMatchResult) => {
    if (anchorMatch && anchorMatch.matched && anchorMatch.boxPx.width > 0 && anchorMatch.boxPx.height > 0) {
      const a = anchorMatch.boxPx;
      res.rectInAnchorPct = {
        left: round2(((res.boxPx.left - a.left) / a.width) * 100),
        top: round2(((res.boxPx.top - a.top) / a.height) * 100),
        width: round2((res.boxPx.width / a.width) * 100),
        height: round2((res.boxPx.height / a.height) * 100),
      };
    }
  };

  const resultsByIdx = new Map<number, SliceMatchResult>();

  if (params.nonOverlapping) {
    const orderedIndices = params.slices
      .map((_, idx) => idx)
      .sort((a, b) => {
        const areaA = decodedSlices[a] ? decodedSlices[a]!.width * decodedSlices[a]!.height : 0;
        const areaB = decodedSlices[b] ? decodedSlices[b]!.width * decodedSlices[b]!.height : 0;
        return areaB - areaA;
      });
    const claimedRects: MatchedRect[] = [];

    for (const idx of orderedIndices) {
      const sliceRgba = decodedSlices[idx];
      if (!sliceRgba) continue;
      const res = await matchSliceInReference({
        refBuf: params.refBuf,
        refRgba,
        sliceRgba,
        sliceUrl: params.slices[idx].url,
        searchRegion,
        excludeRects: claimedRects,
      });
      if (!res) continue;
      if (res.matched && res.confidence >= 0.58) {
        claimedRects.push(res.boxPx);
      }
      attachAnchorPct(res);
      resultsByIdx.set(idx, res);
    }
  } else {
    const concurrency = 4;
    for (let start = 0; start < params.slices.length; start += concurrency) {
      const end = Math.min(params.slices.length, start + concurrency);
      const batchPromises: Array<Promise<void>> = [];
      for (let idx = start; idx < end; idx++) {
        const sliceRgba = decodedSlices[idx];
        if (!sliceRgba) continue;
        batchPromises.push(
          matchSliceInReference({
            refBuf: params.refBuf,
            refRgba,
            sliceRgba,
            sliceUrl: params.slices[idx].url,
            searchRegion,
          }).then((res) => {
            if (!res) return;
            attachAnchorPct(res);
            resultsByIdx.set(idx, res);
          })
        );
      }
      await Promise.all(batchPromises);
    }
  }

  const matches: SliceMatchResult[] = [];
  for (let i = 0; i < params.slices.length; i++) {
    const r = resultsByIdx.get(i);
    if (r) matches.push(r);
  }

  return {
    referenceSize: { width: refRgba.width, height: refRgba.height },
    anchorMatch,
    matches,
  };
}

export interface CarouselSideCardMatch {
  slideIndex: number;
  url: string;
  confidence: number;
  boxPx: MatchedRect;
}

/**
 * 通用 coverflow 侧卡角条匹配（零 PNG 编码往返）：
 * 直接复用内存 RGBA 裁切出缩略图未遮挡角条并在目标左右侧区域定位。
 */
export async function matchCarouselSideCardsInDesign(params: {
  refBuf: Buffer;
  centerBoxPx: MatchedRect;
  inactiveSlides: Array<{ index: number; url: string; buf: Buffer }>;
}): Promise<{
  thumbSize: { width: number; height: number } | null;
  sideCardScale: number | null;
  sideCardScaleY: number | null;
  sideCardOffsetPct: number | null;
  sideCardOffsetYPct: number | null;
  leftCard: CarouselSideCardMatch | null;
  rightCard: CarouselSideCardMatch | null;
}> {
  if (params.inactiveSlides.length === 0 || params.centerBoxPx.width <= 0 || params.centerBoxPx.height <= 0) {
    return {
      thumbSize: null,
      sideCardScale: null,
      sideCardScaleY: null,
      sideCardOffsetPct: null,
      sideCardOffsetYPct: null,
      leftCard: null,
      rightCard: null,
    };
  }

  const [refRgba, decodedSlides] = await Promise.all([
    decodeRgba(params.refBuf),
    Promise.all(
      params.inactiveSlides.map(async (sl) => {
        try {
          return { sl, rgba: await decodeRgba(sl.buf) };
        } catch {
          return null;
        }
      })
    ),
  ]);

  const validSlides = decodedSlides.filter(
    (entry): entry is { sl: { index: number; url: string; buf: Buffer }; rgba: RawImage } =>
      entry !== null
  );
  if (validSlides.length === 0) {
    return {
      thumbSize: null,
      sideCardScale: null,
      sideCardScaleY: null,
      sideCardOffsetPct: null,
      sideCardOffsetYPct: null,
      leftCard: null,
      rightCard: null,
    };
  }

  const thumbW = validSlides[0].rgba.width;
  const thumbH = validSlides[0].rgba.height;
  if (thumbW <= 0 || thumbH <= 0) {
    return {
      thumbSize: null,
      sideCardScale: null,
      sideCardScaleY: null,
      sideCardOffsetPct: null,
      sideCardOffsetYPct: null,
      leftCard: null,
      rightCard: null,
    };
  }

  const sideCardScale = Number(
    Math.max(0.4, Math.min(1, thumbW / params.centerBoxPx.width)).toFixed(4)
  );
  const sideCardScaleY = Number(
    Math.max(0.4, Math.min(1, thumbH / params.centerBoxPx.height)).toFixed(4)
  );

  const stripW = Math.min(thumbW, Math.max(24, Math.round(thumbW * 0.22)));
  const stripH = Math.min(thumbH, Math.max(24, Math.round(thumbH * 0.34)));

  const c = params.centerBoxPx;
  const searchTop = Math.max(0, Math.floor(c.top - 40));
  const searchH = Math.min(refRgba.height - searchTop, Math.ceil(c.height + 80));

  const leftSearchRegion: MatchedRect = {
    left: 0,
    top: searchTop,
    width: Math.min(refRgba.width, Math.ceil(c.left + stripW + 24)),
    height: searchH,
  };
  const rightSearchLeft = Math.max(0, Math.floor(c.left + c.width - stripW - 24));
  const rightSearchRegion: MatchedRect = {
    left: rightSearchLeft,
    top: searchTop,
    width: Math.max(stripW, refRgba.width - rightSearchLeft),
    height: searchH,
  };

  let bestLeft: (CarouselSideCardMatch & { mad: number }) | null = null;
  let bestRight: (CarouselSideCardMatch & { mad: number }) | null = null;

  for (const { sl, rgba } of validSlides) {
    const sw = rgba.width;
    const sh = rgba.height;
    if (sw < stripW || sh < stripH) continue;

    const leftStripRgba = cropRgba(rgba, 0, 0, stripW, stripH);
    const rightStripRgba = cropRgba(rgba, sw - stripW, 0, stripW, stripH);

    const [leftHit, rightHit] = await Promise.all([
      matchSliceInReference({
        refBuf: params.refBuf,
        refRgba,
        sliceRgba: leftStripRgba,
        sliceUrl: sl.url,
        searchRegion: leftSearchRegion,
      }),
      matchSliceInReference({
        refBuf: params.refBuf,
        refRgba,
        sliceRgba: rightStripRgba,
        sliceUrl: sl.url,
        searchRegion: rightSearchRegion,
      }),
    ]);

    if (leftHit?.matched && leftHit.confidence >= 0.58) {
      if (!bestLeft || leftHit.mad < bestLeft.mad) {
        bestLeft = {
          slideIndex: sl.index,
          url: sl.url,
          confidence: leftHit.confidence,
          mad: leftHit.mad,
          boxPx: {
            left: leftHit.boxPx.left,
            top: leftHit.boxPx.top,
            width: sw,
            height: sh,
          },
        };
      }
    }

    if (rightHit?.matched && rightHit.confidence >= 0.58) {
      if (!bestRight || rightHit.mad < bestRight.mad) {
        bestRight = {
          slideIndex: sl.index,
          url: sl.url,
          confidence: rightHit.confidence,
          mad: rightHit.mad,
          boxPx: {
            left: rightHit.boxPx.left + stripW - sw,
            top: rightHit.boxPx.top,
            width: sw,
            height: sh,
          },
        };
      }
    }
  }

  const centerCx = c.left + c.width / 2;
  const centerCy = c.top + c.height / 2;
  const offsets: number[] = [];
  const offsetsY: number[] = [];
  if (bestLeft) {
    const leftCx = bestLeft.boxPx.left + bestLeft.boxPx.width / 2;
    const leftCy = bestLeft.boxPx.top + bestLeft.boxPx.height / 2;
    offsets.push((Math.abs(centerCx - leftCx) / c.width) * 100);
    offsetsY.push(((leftCy - centerCy) / c.height) * 100);
  }
  if (bestRight) {
    const rightCx = bestRight.boxPx.left + bestRight.boxPx.width / 2;
    const rightCy = bestRight.boxPx.top + bestRight.boxPx.height / 2;
    offsets.push((Math.abs(rightCx - centerCx) / c.width) * 100);
    offsetsY.push(((rightCy - centerCy) / c.height) * 100);
  }
  const sideCardOffsetPct =
    offsets.length > 0
      ? Number(
          Math.max(
            15,
            Math.min(95, offsets.reduce((s, v) => s + v, 0) / offsets.length)
          ).toFixed(2)
        )
      : null;
  const sideCardOffsetYPct =
    offsetsY.length > 0
      ? Number(
          Math.max(
            -30,
            Math.min(30, offsetsY.reduce((s, v) => s + v, 0) / offsetsY.length)
          ).toFixed(2)
        )
      : null;

  return {
    thumbSize: { width: thumbW, height: thumbH },
    sideCardScale,
    sideCardScaleY,
    sideCardOffsetPct,
    sideCardOffsetYPct,
    leftCard: bestLeft
      ? {
          slideIndex: bestLeft.slideIndex,
          url: bestLeft.url,
          confidence: bestLeft.confidence,
          boxPx: bestLeft.boxPx,
        }
      : null,
    rightCard: bestRight
      ? {
          slideIndex: bestRight.slideIndex,
          url: bestRight.url,
          confidence: bestRight.confidence,
          boxPx: bestRight.boxPx,
        }
      : null,
  };
}
