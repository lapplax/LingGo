import fs from 'node:fs/promises';
import path from 'node:path';
import type { LingGoDemoTool } from '@/lib/linggo-adapter/tools';
import { runPixelmatchOnBuffers } from './pixel-diff';

export interface VisionDiffToolOptions {
  /** 自定义图片读取器（默认支持 http(s) URL 与 public/ 下的本地路径） */
  loadImageBuffer?: (url: string) => Promise<Buffer | null>;
  /**
   * 自定义差异图保存器：把差异 PNG 写入本地 public/uploads 或上传 OSS/S3 并返回可访问 URL。
   * 传入后，工具会自动把 diffImageUrl 注入到模型的视觉上下文（inspectImageUrl）里看图分析。
   */
  saveDiffPng?: (buffer: Buffer, filename: string) => Promise<string>;
}

async function defaultLoadImageBuffer(rawUrl: string): Promise<Buffer | null> {
  const clean = (rawUrl || '').trim();
  if (!clean) return null;
  if (clean.startsWith('http://') || clean.startsWith('https://')) {
    try {
      const resp = await fetch(clean);
      if (!resp.ok) return null;
      return Buffer.from(await resp.arrayBuffer());
    } catch {
      return null;
    }
  }
  if (clean.startsWith('/') && !clean.includes('..') && !clean.includes('\\')) {
    const publicDir = path.resolve(process.cwd(), 'public');
    const abs = path.resolve(publicDir, clean.replace(/^\/+/, ''));
    if (!abs.startsWith(publicDir + path.sep)) return null;
    try {
      return await fs.readFile(abs);
    } catch {
      return null;
    }
  }
  return null;
}

async function defaultSaveDiffPng(buffer: Buffer, filename: string): Promise<string> {
  const relDir = path.join('uploads', 'linggo-diffs');
  const absDir = path.resolve(process.cwd(), 'public', relDir);
  await fs.mkdir(absDir, { recursive: true });
  const absPath = path.join(absDir, filename);
  await fs.writeFile(absPath, buffer);
  return `/${relDir}/${filename}`.replace(/\\/g, '/');
}

/**
 * 可选插件：两张图像素级对比工具（依赖 pixelmatch）。
 * 接入方式：npm install pixelmatch 后，在 src/lib/linggo-adapter/tools.ts 中展开合并到 LINGGO_TOOLS。
 */
export function createVisionDiffTools(options?: VisionDiffToolOptions): LingGoDemoTool[] {
  const loadBuf = options?.loadImageBuffer ?? defaultLoadImageBuffer;
  const saveDiff = options?.saveDiffPng ?? defaultSaveDiffPng;

  return [
    {
      name: 'image_pixel_diff',
      title: '两张图像素级对比',
      description:
        '使用 pixelmatch 逐像素比对基准图（baselineUrl）与实测图（actualUrl），输出差异像素数、差异百分比并生成红底高亮差异图（同时自动注入视觉上下文供模型分析偏差位置）。',
      risk: 'read',
      schema: {
        type: 'function',
        name: 'image_pixel_diff',
        description: '逐像素对比两张图片，输出差异率与高亮差异图',
        parameters: {
          type: 'object',
          properties: {
            baselineUrl: {
              type: 'string',
              description: '基准图 / 设计稿 URL 或站内路径',
            },
            actualUrl: {
              type: 'string',
              description: '待比对的实际截图 URL 或站内路径',
            },
            threshold: {
              type: 'number',
              description: '可选：pixelmatch 色彩容差阈值（0~1），默认 0.14',
            },
          },
          required: ['baselineUrl', 'actualUrl'],
        },
      },
      execute: async (args) => {
        const baselineUrl = String(args.baselineUrl || '').trim();
        const actualUrl = String(args.actualUrl || '').trim();
        const threshold =
          typeof args.threshold === 'number' && args.threshold >= 0 && args.threshold <= 1
            ? args.threshold
            : 0.14;

        if (!baselineUrl || !actualUrl) {
          return {
            ok: false,
            summary: '缺少 baselineUrl 或 actualUrl',
            outputText: JSON.stringify({ ok: false, error: 'baselineUrl 和 actualUrl 为必填项' }),
          };
        }

        const [baselineBuf, actualBuf] = await Promise.all([
          loadBuf(baselineUrl),
          loadBuf(actualUrl),
        ]);
        if (!baselineBuf || !actualBuf) {
          return {
            ok: false,
            summary: '基准图或实测图读取失败',
            outputText: JSON.stringify({
              ok: false,
              error: !baselineBuf
                ? `无法读取基准图：${baselineUrl}`
                : `无法读取实测图：${actualUrl}`,
            }),
          };
        }

        const diff = await runPixelmatchOnBuffers({ baselineBuf, actualBuf, threshold });
        let diffImageUrl: string | undefined;
        try {
          const filename = `diff_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.png`;
          diffImageUrl = await saveDiff(diff.diffPngBuf, filename);
        } catch {
          // 保存失败仍返回数值结果
        }

        return {
          ok: true,
          summary: `像素差异率 ${diff.mismatchPct}%（${diff.mismatchPixels}/${diff.totalPixels} px）`,
          ...(diffImageUrl ? { inspectImageUrl: diffImageUrl } : {}),
          outputText: JSON.stringify(
            {
              ok: true,
              width: diff.width,
              height: diff.height,
              mismatchPixels: diff.mismatchPixels,
              totalPixels: diff.totalPixels,
              mismatchPct: diff.mismatchPct,
              ...(diffImageUrl ? { diffImageUrl } : {}),
            },
            null,
            2
          ),
        };
      },
    },
  ];
}
