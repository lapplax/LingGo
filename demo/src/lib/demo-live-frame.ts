import sharp from 'sharp';
import {
  normalizeDemoTheme,
  renderLiveViewportSvg,
  type DemoTheme,
} from './demo-shared-frames.mjs';

export async function renderLiveFrameJpeg(
  frameIndex = 0,
  theme: DemoTheme | string | null = 'dark'
): Promise<Buffer> {
  const svg = renderLiveViewportSvg({
    frameIndex,
    theme: normalizeDemoTheme(theme),
    runtimeLabel: 'Local Node',
  });
  return sharp(Buffer.from(svg)).resize(1280, 720).jpeg({ quality: 82 }).toBuffer();
}
