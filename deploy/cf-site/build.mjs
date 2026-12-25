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
import {
  DEMO_VISION_SAMPLE_SVGS,
  DEMO_VISION_SAMPLE_URLS,
} from '../../demo/src/lib/demo-shared-frames.mjs';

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

  const designBuf = await sharp(Buffer.from(DEMO_VISION_SAMPLE_SVGS.designSvg)).png().toBuffer();
  const diffBuf = await sharp(Buffer.from(DEMO_VISION_SAMPLE_SVGS.diffSvg)).png().toBuffer();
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

  const samples = { ...DEMO_VISION_SAMPLE_URLS };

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
    writeFileSync(
      path.join(distDir, '_headers'),
      `/
  Cache-Control: no-cache, no-store, must-revalidate
  CDN-Cache-Control: no-store
  Pragma: no-cache
  Expires: 0
/index.html
  Cache-Control: no-cache, no-store, must-revalidate
  CDN-Cache-Control: no-store
  Pragma: no-cache
  Expires: 0
/_next/static/*
  Cache-Control: public, max-age=31536000, immutable
`,
      'utf8'
    );

    console.log(`✓ Static site built into ${distDir}`);
  } finally {
    rmSync(stagingRoot, { recursive: true, force: true });
  }
}

await main();
