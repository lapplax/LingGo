import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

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
    const designSvg = `<svg width="640" height="360" xmlns="http://www.w3.org/2000/svg">
      <rect width="640" height="360" fill="#111110"/>
      <rect x="28" y="24" width="584" height="56" rx="12" fill="#1e1e1c" stroke="#3a3a36"/>
      <text x="52" y="59" font-family="sans-serif" font-size="22" font-weight="700" fill="#f5f5f4">LingGo Vision Lab</text>
      <rect x="468" y="38" width="124" height="28" rx="14" fill="#2563eb"/>
      <text x="530" y="57" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#ffffff">LIVE READY</text>
      <rect x="28" y="104" width="380" height="224" rx="14" fill="#181816" stroke="#2f2f2b"/>
      <text x="56" y="156" font-family="sans-serif" font-size="28" font-weight="700" fill="#ffffff">1px Precision Match</text>
      <text x="56" y="192" font-family="sans-serif" font-size="15" fill="#a8a29e">Sharp + Pixelmatch deterministic verification</text>
      <rect x="56" y="244" width="160" height="48" rx="10" fill="#2563eb"/>
      <text x="136" y="274" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="600" fill="#ffffff">START CHECK</text>
      <rect x="432" y="104" width="180" height="224" rx="14" fill="#181816" stroke="#2f2f2b"/>
      <circle cx="522" cy="186" r="40" fill="#0f172a" stroke="#3b82f6" stroke-width="4"/>
      <text x="522" y="193" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="700" fill="#60a5fa">OK</text>
      <text x="522" y="268" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#d6d3d1">Baseline Frame</text>
    </svg>`;

    const diffSvg = `<svg width="640" height="360" xmlns="http://www.w3.org/2000/svg">
      <rect width="640" height="360" fill="#111110"/>
      <rect x="28" y="24" width="584" height="56" rx="12" fill="#1e1e1c" stroke="#3a3a36"/>
      <text x="52" y="59" font-family="sans-serif" font-size="22" font-weight="700" fill="#f5f5f4">LingGo Vision Lab</text>
      <rect x="468" y="38" width="124" height="28" rx="14" fill="#16a34a"/>
      <text x="530" y="57" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#ffffff">LIVE READY</text>
      <rect x="28" y="104" width="380" height="224" rx="14" fill="#181816" stroke="#2f2f2b"/>
      <text x="56" y="156" font-family="sans-serif" font-size="28" font-weight="700" fill="#ffffff">1px Precision Match</text>
      <text x="56" y="192" font-family="sans-serif" font-size="15" fill="#a8a29e">Sharp + Pixelmatch deterministic verification</text>
      <rect x="66" y="244" width="160" height="48" rx="10" fill="#2563eb"/>
      <text x="146" y="274" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="600" fill="#ffffff">START CHECK</text>
      <rect x="432" y="104" width="180" height="224" rx="14" fill="#181816" stroke="#2f2f2b"/>
      <circle cx="522" cy="186" r="40" fill="#0f172a" stroke="#3b82f6" stroke-width="4"/>
      <text x="522" y="193" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="700" fill="#60a5fa">OK</text>
      <text x="522" y="268" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#d6d3d1">Shifted +10px</text>
    </svg>`;

    const designBuf = await sharp(Buffer.from(designSvg)).png().toBuffer();
    const diffBuf = await sharp(Buffer.from(diffSvg)).png().toBuffer();
    const ctaBuf = await sharp(designBuf).extract({ left: 56, top: 244, width: 160, height: 48 }).png().toBuffer();
    const badgeBuf = await sharp(designBuf).extract({ left: 468, top: 38, width: 124, height: 28 }).png().toBuffer();

    fs.writeFileSync(designPath, designBuf);
    fs.writeFileSync(diffPath, diffBuf);
    fs.writeFileSync(ctaPath, ctaBuf);
    fs.writeFileSync(badgePath, badgeBuf);
  }

  return {
    designUrl: '/uploads/demo-samples/design.png',
    diffUrl: '/uploads/demo-samples/screenshot-diff.png',
    ctaSliceUrl: '/uploads/demo-samples/slice-cta.png',
    badgeSliceUrl: '/uploads/demo-samples/slice-badge.png',
  };
}
