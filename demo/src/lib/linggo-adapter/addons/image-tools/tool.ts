import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { LingGoDemoTool } from '@/lib/linggo-adapter/tools';

export interface ImageToolsOptions {
  /** 自定义图片读取器（默认支持 http(s) URL 与 public/ 下的本地路径） */
  loadImageBuffer?: (url: string) => Promise<Buffer | null>;
  /** 自定义裁剪结果保存器（默认保存到 public/uploads/linggo-crops/ 并返回相对 URL） */
  saveCroppedPng?: (buffer: Buffer, filename: string) => Promise<string>;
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

async function defaultSaveCroppedPng(buffer: Buffer, filename: string): Promise<string> {
  const relDir = path.join('uploads', 'linggo-crops');
  const absDir = path.resolve(process.cwd(), 'public', relDir);
  await fs.mkdir(absDir, { recursive: true });
  const absPath = path.join(absDir, filename);
  await fs.writeFile(absPath, buffer);
  return `/${relDir}/${filename}`.replace(/\\/g, '/');
}

/**
 * 可选插件：通用视觉看图与图片裁剪工具（image_inspect + image_crop）。
 * 依赖：仅需核心必填依赖 sharp，无需额外安装包。
 */
export function createImageTools(options?: ImageToolsOptions): LingGoDemoTool[] {
  const loadBuf = options?.loadImageBuffer ?? defaultLoadImageBuffer;
  const saveCropped = options?.saveCroppedPng ?? defaultSaveCroppedPng;

  return [
    {
      name: 'image_inspect',
      title: '查看图片元数据并注入视觉看图',
      description:
        '读取指定图片的真实像素尺寸（width/height/format/aspectRatio），并把图片注入到当前模型的视觉上下文中，让模型直接“看图”理解内容。',
      risk: 'read',
      schema: {
        type: 'function',
        name: 'image_inspect',
        description: '读取图片真实尺寸并加载到模型视觉上下文中',
        parameters: {
          type: 'object',
          properties: {
            imageUrl: {
              type: 'string',
              description: '图片 URL 或站内路径（如 /uploads/demo.png 或 https://...）',
            },
          },
          required: ['imageUrl'],
        },
      },
      execute: async (args) => {
        const imageUrl = String(args.imageUrl || '').trim();
        if (!imageUrl) {
          return {
            ok: false,
            summary: '缺少 imageUrl',
            outputText: JSON.stringify({ ok: false, error: 'imageUrl 不能为空' }),
          };
        }
        const buf = await loadBuf(imageUrl);
        if (!buf) {
          return {
            ok: false,
            summary: '无法读取图片',
            outputText: JSON.stringify({ ok: false, error: `无法读取图片：${imageUrl}` }),
          };
        }
        const meta = await sharp(buf).metadata();
        const width = meta.width ?? 0;
        const height = meta.height ?? 0;
        const aspectRatio = height > 0 ? Number((width / height).toFixed(4)) : null;

        return {
          ok: true,
          inspectImageUrl: imageUrl,
          summary: `已加载图片 ${width}×${height}（${meta.format || 'image'}）`,
          outputText: JSON.stringify(
            {
              ok: true,
              imageUrl,
              width,
              height,
              format: meta.format ?? null,
              hasAlpha: Boolean(meta.hasAlpha),
              aspectRatio,
            },
            null,
            2
          ),
        };
      },
    },
    {
      name: 'image_crop',
      title: '按像素或百分比裁剪图片',
      description:
        '从源图片中按指定矩形区域裁剪生成新的 PNG 图片（支持 unit="px" 像素或 unit="pct" 百分比坐标），返回新图片 URL 与精确宽高。',
      risk: 'write',
      schema: {
        type: 'function',
        name: 'image_crop',
        description: '按像素或百分比坐标裁剪图片并保存为新 PNG',
        parameters: {
          type: 'object',
          properties: {
            imageUrl: { type: 'string', description: '源图片 URL 或站内路径' },
            unit: {
              type: 'string',
              enum: ['px', 'pct'],
              description: '坐标单位：px（像素，默认）或 pct（0~100 百分比）',
            },
            left: { type: 'number', description: '裁剪起点 X' },
            top: { type: 'number', description: '裁剪起点 Y' },
            width: { type: 'number', description: '裁剪宽度' },
            height: { type: 'number', description: '裁剪高度' },
            filename: { type: 'string', description: '可选：输出文件名（不含路径）' },
          },
          required: ['imageUrl', 'left', 'top', 'width', 'height'],
        },
      },
      execute: async (args) => {
        const imageUrl = String(args.imageUrl || '').trim();
        const unit = args.unit === 'pct' ? 'pct' : 'px';
        const rawLeft = Number(args.left);
        const rawTop = Number(args.top);
        const rawWidth = Number(args.width);
        const rawHeight = Number(args.height);

        if (
          !imageUrl ||
          !Number.isFinite(rawLeft) ||
          !Number.isFinite(rawTop) ||
          !Number.isFinite(rawWidth) ||
          !Number.isFinite(rawHeight) ||
          rawWidth <= 0 ||
          rawHeight <= 0
        ) {
          return {
            ok: false,
            summary: '裁剪参数无效',
            outputText: JSON.stringify({
              ok: false,
              error: 'imageUrl 和合法的 left/top/width/height 为必填项',
            }),
          };
        }

        const buf = await loadBuf(imageUrl);
        if (!buf) {
          return {
            ok: false,
            summary: '无法读取源图片',
            outputText: JSON.stringify({ ok: false, error: `无法读取源图片：${imageUrl}` }),
          };
        }

        const meta = await sharp(buf).metadata();
        const imgW = meta.width ?? 0;
        const imgH = meta.height ?? 0;
        if (imgW <= 0 || imgH <= 0) {
          return {
            ok: false,
            summary: '源图片尺寸异常',
            outputText: JSON.stringify({ ok: false, error: '无法解析源图片宽高' }),
          };
        }

        const pxLeft = Math.max(
          0,
          Math.min(imgW - 1, Math.round(unit === 'pct' ? (rawLeft / 100) * imgW : rawLeft))
        );
        const pxTop = Math.max(
          0,
          Math.min(imgH - 1, Math.round(unit === 'pct' ? (rawTop / 100) * imgH : rawTop))
        );
        const pxWidth = Math.max(
          1,
          Math.min(imgW - pxLeft, Math.round(unit === 'pct' ? (rawWidth / 100) * imgW : rawWidth))
        );
        const pxHeight = Math.max(
          1,
          Math.min(
            imgH - pxTop,
            Math.round(unit === 'pct' ? (rawHeight / 100) * imgH : rawHeight)
          )
        );

        const croppedBuf = await sharp(buf)
          .extract({ left: pxLeft, top: pxTop, width: pxWidth, height: pxHeight })
          .png()
          .toBuffer();

        const rawName = typeof args.filename === 'string' ? args.filename.trim() : '';
        const safeName = rawName
          ? `${rawName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.png$/i, '')}.png`
          : `crop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.png`;

        const savedUrl = await saveCropped(croppedBuf, safeName);

        return {
          ok: true,
          writtenToDraft: true,
          inspectImageUrl: savedUrl,
          summary: `已裁剪生成 ${pxWidth}×${pxHeight} 图片`,
          outputText: JSON.stringify(
            {
              ok: true,
              url: savedUrl,
              width: pxWidth,
              height: pxHeight,
              aspectRatio: Number((pxWidth / pxHeight).toFixed(4)),
              extractPx: { left: pxLeft, top: pxTop, width: pxWidth, height: pxHeight },
            },
            null,
            2
          ),
        };
      },
    },
  ];
}
