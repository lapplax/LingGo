import { NextResponse } from 'next/server';
import type { AgentAttachment } from '@/lib/linggo-core';
import { MAX_DOC_BYTES, parseDocumentBuffer } from '@/lib/linggo-adapter/addons/doc-parser/parser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 可选路由模板：文档上传解析接口。
 * 拷入目标项目的 src/app/api/linggo/parse-file/route.ts 即可让灵构抽屉支持拖入解析
 * Excel (.xlsx)、Word (.docx)、PDF (.pdf)、CSV、Markdown、TXT、JSON 文档。
 *
 * 生产环境请在 POST 顶部加上你项目的登录鉴权校验。
 */
export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json(
        { ok: false, message: '请选择要上传解析的文档文件。' },
        { status: 400 }
      );
    }

    if (file.size > MAX_DOC_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          message: `文档体积过大（当前 ${(file.size / 1024 / 1024).toFixed(1)} MB），单个文档上限为 10 MB。`,
        },
        { status: 400 }
      );
    }

    const filename = file.name || 'document';
    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = await parseDocumentBuffer({
      buffer,
      filename,
      contentType: file.type,
    });

    const attachment: AgentAttachment = {
      kind: 'document',
      filename,
      contentType: file.type || 'application/octet-stream',
      size: file.size,
      extractedText: parsed.text,
      truncated: parsed.truncated,
      summary: parsed.summary,
    };

    return NextResponse.json({ ok: true, attachment });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : '文档解析失败，请检查文件是否损坏或加密。',
      },
      { status: 400 }
    );
  }
}
