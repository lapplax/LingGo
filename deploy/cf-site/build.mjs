#!/usr/bin/env node
/**
 * Build the complete LingGo Showcase static frontend (`demo/`) + pre-rendered vision addon
 * samples into `deploy/cf-site/dist/` without modifying local `demo/` SQLite / Next server setup.
 */
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const demoDir = path.join(repoRoot, 'demo');
const distDir = path.join(__dirname, 'dist');

const requireFromDemo = createRequire(path.join(demoDir, 'package.json'));
const sharp = requireFromDemo('sharp');
const pixelmatchMod = requireFromDemo('pixelmatch');
const pixelmatch =
  typeof pixelmatchMod === 'function' ? pixelmatchMod : pixelmatchMod.default;
const { PNG } = await (async () => {
  try {
    return requireFromDemo('pngjs');
  } catch {
    return { PNG: null };
  }
})();

async function generateVisionSampleAssets(publicSamplesDir, rawJsonOutPath) {
  mkdirSync(publicSamplesDir, { recursive: true });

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
  const croppedPanelBuf = await sharp(designBuf).extract({ left: 28, top: 104, width: 380, height: 224 }).png().toBuffer();

  // Compute real pixelmatch diff buffer
  const width = 640;
  const height = 360;
  const rawDesign = await sharp(designBuf).ensureAlpha().raw().toBuffer();
  const rawDiff = await sharp(diffBuf).ensureAlpha().raw().toBuffer();
  const diffRaw = Buffer.alloc(width * height * 4);
  const diffPixels = pixelmatch(rawDesign, rawDiff, diffRaw, width, height, { threshold: 0.1 });
  const totalPixels = width * height;
  const diffPct = Number(((diffPixels / totalPixels) * 100).toFixed(2));
  const diffHeatmapBuf = await sharp(diffRaw, { raw: { width, height, channels: 4 } }).png().toBuffer();

  // Annotated slice match overlay image
  const matchSvgOverlay = `<svg width="640" height="360" xmlns="http://www.w3.org/2000/svg">
    <rect x="56" y="244" width="160" height="48" fill="rgba(16,185,129,0.18)" stroke="#10b981" stroke-width="2.5"/>
    <text x="56" y="238" font-family="monospace" font-size="12" fill="#34d399">#1 slice-cta (8.75%, 67.78%)</text>
    <rect x="468" y="38" width="124" height="28" fill="rgba(59,130,246,0.18)" stroke="#3b82f6" stroke-width="2.5"/>
    <text x="468" y="32" font-family="monospace" font-size="12" fill="#60a5fa">#2 slice-badge (73.13%, 10.56%)</text>
  </svg>`;
  const matchOverlayBuf = await sharp(designBuf)
    .composite([{ input: Buffer.from(matchSvgOverlay), top: 0, left: 0 }])
    .png()
    .toBuffer();

  writeFileSync(path.join(publicSamplesDir, 'design.png'), designBuf);
  writeFileSync(path.join(publicSamplesDir, 'screenshot-diff.png'), diffBuf);
  writeFileSync(path.join(publicSamplesDir, 'slice-cta.png'), ctaBuf);
  writeFileSync(path.join(publicSamplesDir, 'slice-badge.png'), badgeBuf);
  writeFileSync(path.join(publicSamplesDir, 'demo-cropped-panel.png'), croppedPanelBuf);
  writeFileSync(path.join(publicSamplesDir, 'pixel-diff-heatmap.png'), diffHeatmapBuf);
  writeFileSync(path.join(publicSamplesDir, 'slice-match-overlay.png'), matchOverlayBuf);

  const samples = {
    designUrl: '/uploads/demo-samples/design.png',
    diffUrl: '/uploads/demo-samples/screenshot-diff.png',
    ctaSliceUrl: '/uploads/demo-samples/slice-cta.png',
    badgeSliceUrl: '/uploads/demo-samples/slice-badge.png',
  };

  const addonResults = {
    samples,
    actions: {
      image_inspect: {
        ok: true,
        action: 'image_inspect',
        args: { imageUrl: samples.designUrl },
        summary: '已读取图像尺寸（640 × 360 png）',
        outputText: JSON.stringify(
          {
            ok: true,
            width: 640,
            height: 360,
            format: 'png',
            aspectRatio: '16:9',
            sizeBytes: designBuf.length,
            inspectImageUrl: samples.designUrl,
          },
          null,
          2
        ),
        inspectImageUrl: samples.designUrl,
        samples,
      },
      image_crop: {
        ok: true,
        action: 'image_crop',
        args: {
          imageUrl: samples.designUrl,
          unit: 'px',
          x: 28,
          y: 104,
          width: 380,
          height: 224,
          filename: 'demo-cropped-panel.png',
        },
        summary: '裁剪完成（380 × 224）',
        outputText: JSON.stringify(
          {
            ok: true,
            sourceWidth: 640,
            sourceHeight: 360,
            cropRect: { x: 28, y: 104, width: 380, height: 224 },
            outputUrl: '/uploads/demo-samples/demo-cropped-panel.png',
            sizeBytes: croppedPanelBuf.length,
          },
          null,
          2
        ),
        inspectImageUrl: '/uploads/demo-samples/demo-cropped-panel.png',
        samples,
      },
      image_pixel_diff: {
        ok: true,
        action: 'image_pixel_diff',
        args: {
          referenceUrl: samples.designUrl,
          actualUrl: samples.diffUrl,
          threshold: 0.1,
        },
        summary: `像素差异 ${diffPct}%（${diffPixels} / ${totalPixels} px）`,
        outputText: JSON.stringify(
          {
            ok: true,
            width,
            height,
            totalPixels,
            diffPixels,
            diffPercent: diffPct,
            similarityPercent: Number((100 - diffPct).toFixed(2)),
            heatmapUrl: '/uploads/demo-samples/pixel-diff-heatmap.png',
          },
          null,
          2
        ),
        inspectImageUrl: '/uploads/demo-samples/pixel-diff-heatmap.png',
        samples,
      },
      image_match_slices: {
        ok: true,
        action: 'image_match_slices',
        args: {
          referenceUrl: samples.designUrl,
          sliceUrls: [samples.ctaSliceUrl, samples.badgeSliceUrl],
          nonOverlapping: true,
        },
        summary: '已精准定位 2 张切图（平均 RMSE < 0.1 px）',
        outputText: JSON.stringify(
          {
            ok: true,
            referenceWidth: 640,
            referenceHeight: 360,
            matches: [
              {
                index: 0,
                sliceUrl: samples.ctaSliceUrl,
                x: 56,
                y: 244,
                width: 160,
                height: 48,
                xPercent: 8.75,
                yPercent: 67.78,
                widthPercent: 25,
                heightPercent: 13.33,
                rmse: 0,
              },
              {
                index: 1,
                sliceUrl: samples.badgeSliceUrl,
                x: 468,
                y: 38,
                width: 124,
                height: 28,
                xPercent: 73.13,
                yPercent: 10.56,
                widthPercent: 19.38,
                heightPercent: 7.78,
                rmse: 0,
              },
            ],
          },
          null,
          2
        ),
        inspectImageUrl: '/uploads/demo-samples/slice-match-overlay.png',
        samples,
      },
    },
  };

  writeFileSync(rawJsonOutPath, JSON.stringify(addonResults, null, 2) + '\n', 'utf8');
  console.log(`✓ Generated 7 real vision PNG assets + addon-results.json (diff=${diffPct}%)`);
  void PNG;
}

async function main() {
  const stagingRoot = mkdtempSync(path.join(tmpdir(), 'linggo-cf-site-'));
  const stagedDemo = path.join(stagingRoot, 'demo');

  try {
    mkdirSync(stagedDemo, { recursive: true });
    writeFileSync(
      path.join(stagingRoot, 'registry.json'),
      readFileSync(path.join(repoRoot, 'registry.json'), 'utf8'),
      'utf8'
    );

    // Copy demo files excluding node_modules, .next, .data, out, and src/app/api
    for (const entry of readdirSync(demoDir)) {
      if (['node_modules', '.next', '.data', 'out', 'next-config.export.ts'].includes(entry)) {
        continue;
      }
      const src = path.join(demoDir, entry);
      const dst = path.join(stagedDemo, entry);
      cpSync(src, dst, { recursive: true });
    }

    // Remove Next API routes from static export build (Worker handles /api/*)
    const stagedApiDir = path.join(stagedDemo, 'src', 'app', 'api');
    if (existsSync(stagedApiDir)) {
      rmSync(stagedApiDir, { recursive: true, force: true });
    }

    // Symlink demo/node_modules for fast static Next.js build
    symlinkSync(path.join(demoDir, 'node_modules'), path.join(stagedDemo, 'node_modules'));

    // Replace next.config.ts with static export config
    writeFileSync(
      path.join(stagedDemo, 'next.config.ts'),
      `import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
};

export default nextConfig;
`,
      'utf8'
    );

    // Generate real sharp/pixelmatch sample PNGs & results JSON into stagedDemo/public
    const stagedSamplesDir = path.join(stagedDemo, 'public', 'uploads', 'demo-samples');
    await generateVisionSampleAssets(
      stagedSamplesDir,
      path.join(stagedSamplesDir, 'addon-results.json')
    );

    console.log('→ Building Next.js static export for Cloudflare Workers Assets...');
    execSync('npx --no-install next build --webpack', {
      cwd: stagedDemo,
      stdio: 'inherit',
      env: { ...process.env, NODE_ENV: 'production' },
    });

    const outDir = path.join(stagedDemo, 'out');
    if (!existsSync(path.join(outDir, 'index.html'))) {
      throw new Error('Static export failed: out/index.html missing');
    }

    rmSync(distDir, { recursive: true, force: true });
    cpSync(outDir, distDir, { recursive: true });

    // Remove Next-generated _next static bloat? Keep everything under dist/ intact.
    console.log(`✓ Static site built into ${distDir}`);
  } finally {
    rmSync(stagingRoot, { recursive: true, force: true });
  }
}

await main();
