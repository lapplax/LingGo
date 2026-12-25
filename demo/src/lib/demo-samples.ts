import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  DEMO_VISION_SAMPLE_SVGS,
  DEMO_VISION_SAMPLE_URLS,
} from './demo-shared-frames.mjs';

export interface DemoSampleSet {
  designUrl: string;
  diffUrl: string;
  ctaSliceUrl: string;
  badgeSliceUrl: string;
}

const SAMPLE_SUBDIR = path.join('uploads', 'demo-samples');

export async function ensureDemoSamples(): Promise<DemoSampleSet> {
  const dir = path.join(process.cwd(), 'public', SAMPLE_SUBDIR);
  fs.mkdirSync(dir, { recursive: true });

  const designPath = path.join(dir, 'design.png');
  const diffPath = path.join(dir, 'screenshot-diff.png');
  const ctaPath = path.join(dir, 'slice-cta.png');
  const badgePath = path.join(dir, 'slice-badge.png');

  if (!fs.existsSync(designPath) || !fs.existsSync(diffPath) || !fs.existsSync(ctaPath) || !fs.existsSync(badgePath)) {
    const designBuf = await sharp(Buffer.from(DEMO_VISION_SAMPLE_SVGS.designSvg)).png().toBuffer();
    const diffBuf = await sharp(Buffer.from(DEMO_VISION_SAMPLE_SVGS.diffSvg)).png().toBuffer();
    const ctaBuf = await sharp(designBuf).extract({ left: 56, top: 244, width: 160, height: 48 }).png().toBuffer();
    const badgeBuf = await sharp(designBuf).extract({ left: 468, top: 38, width: 124, height: 28 }).png().toBuffer();

    fs.writeFileSync(designPath, designBuf);
    fs.writeFileSync(diffPath, diffBuf);
    fs.writeFileSync(ctaPath, ctaBuf);
    fs.writeFileSync(badgePath, badgeBuf);
  }

  return { ...DEMO_VISION_SAMPLE_URLS };
}
