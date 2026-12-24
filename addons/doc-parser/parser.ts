import { Readable } from 'node:stream';

export const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_EXTRACTED_CHARS = 24_000;
const MAX_EXCEL_SHEETS = 10;
const MAX_EXCEL_ROWS_PER_SHEET = 300;
const MAX_EXCEL_COLS_PER_ROW = 40;

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json']);

export interface ParsedDocumentResult {
  text: string;
  truncated: boolean;
  summary: string;
}

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return '';
  return filename.slice(idx + 1).trim().toLowerCase();
}

function truncateText(raw: string): { text: string; truncated: boolean } {
  const cleaned = raw.replace(/\r\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  if (cleaned.length <= MAX_EXTRACTED_CHARS) {
    return { text: cleaned, truncated: false };
  }
  return {
    text: `${cleaned.slice(0, MAX_EXTRACTED_CHARS)}\n\n[内容过长，已截断至前 ${MAX_EXTRACTED_CHARS} 字；如需处理剩余内容请分批上传或指定工作表]`,
    truncated: true,
  };
}

function stringifyExcelCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.replace(/\r?\n/g, ' ').trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.richText)) {
      return rec.richText
        .map((part) =>
          part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
            ? (part as { text: string }).text
            : ''
        )
        .join('')
        .replace(/\r?\n/g, ' ')
        .trim();
    }
    if (rec.result !== undefined && rec.result !== null) {
      return stringifyExcelCell(rec.result);
    }
    if (typeof rec.text === 'string') {
      return rec.text.replace(/\r?\n/g, ' ').trim();
    }
  }
  return String(value).replace(/\r?\n/g, ' ').trim();
}

async function parseXlsxFullWorkbook(
  WorkbookCtor: new () => import('exceljs').Workbook,
  buffer: Buffer
): Promise<ParsedDocumentResult> {
  const workbook = new WorkbookCtor();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);

  const sheets = workbook.worksheets.slice(0, MAX_EXCEL_SHEETS);
  const parts: string[] = [];
  let totalRows = 0;
  let sheetTruncated = workbook.worksheets.length > MAX_EXCEL_SHEETS;

  for (const sheet of sheets) {
    const rowsText: string[] = [];
    let sheetRowCount = 0;

    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (sheetRowCount >= MAX_EXCEL_ROWS_PER_SHEET) {
        sheetTruncated = true;
        return;
      }
      const rawValues = Array.isArray(row.values)
        ? row.values.slice(1, MAX_EXCEL_COLS_PER_ROW + 1)
        : [];
      const cells = rawValues.map((cell) => stringifyExcelCell(cell));
      while (cells.length > 0 && cells[cells.length - 1] === '') {
        cells.pop();
      }
      if (cells.length === 0 || cells.every((c) => c === '')) return;
      rowsText.push(cells.join('\t'));
      sheetRowCount++;
      totalRows++;
    });

    if (rowsText.length > 0) {
      parts.push(`### 工作表：${sheet.name}（共 ${sheetRowCount} 行）\n${rowsText.join('\n')}`);
    }
  }

  if (parts.length === 0) {
    throw new Error('该 Excel 文件未提取到有效单元格内容。');
  }

  const { text, truncated } = truncateText(parts.join('\n\n'));
  return {
    text,
    truncated: truncated || sheetTruncated,
    summary: `${workbook.worksheets.length} 个工作表 · ${totalRows} 行 · 约 ${text.length} 字`,
  };
}

export async function parseXlsxBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  const ExcelJS = await import('exceljs');
  const mod = (ExcelJS.default ?? ExcelJS) as unknown as {
    stream?: {
      xlsx?: {
        WorkbookReader?: new (
          input: Readable,
          options?: {
            worksheets?: 'emit' | 'ignore';
            entries?: 'emit' | 'ignore';
            sharedStrings?: 'cache' | 'emit' | 'ignore';
          }
        ) => AsyncIterable<{
          name?: string;
          [Symbol.asyncIterator](): AsyncIterator<{ values?: unknown[] }>;
        }>;
      };
    };
  };
  const WorkbookReaderCtor = mod.stream?.xlsx?.WorkbookReader;

  if (WorkbookReaderCtor) {
    const stream = Readable.from([buffer]);
    const reader = new WorkbookReaderCtor(stream, {
      worksheets: 'emit',
      entries: 'emit',
      sharedStrings: 'cache',
    });

    const parts: string[] = [];
    let sheetCount = 0;
    let totalRows = 0;
    let sheetTruncated = false;

    try {
      for await (const worksheetReader of reader) {
        sheetCount++;
        if (sheetCount > MAX_EXCEL_SHEETS) {
          sheetTruncated = true;
          stream.destroy();
          break;
        }

        const sheetName = worksheetReader.name || `Sheet${sheetCount}`;
        const rowsText: string[] = [];
        let sheetRowCount = 0;

        for await (const row of worksheetReader) {
          if (sheetRowCount >= MAX_EXCEL_ROWS_PER_SHEET) {
            sheetTruncated = true;
            // 流式 reader 需要尽量消费或安全跳过当前 sheet 剩余行事件
            continue;
          }
          const rawValues = Array.isArray(row.values)
            ? row.values.slice(1, MAX_EXCEL_COLS_PER_ROW + 1)
            : [];
          const cells = rawValues.map((cell) => stringifyExcelCell(cell));
          while (cells.length > 0 && cells[cells.length - 1] === '') {
            cells.pop();
          }
          if (cells.length === 0 || cells.every((c) => c === '')) continue;
          rowsText.push(cells.join('\t'));
          sheetRowCount++;
          totalRows++;
        }

        if (rowsText.length > 0) {
          parts.push(`### 工作表：${sheetName}（共 ${sheetRowCount} 行）\n${rowsText.join('\n')}`);
        }
      }
    } catch (err) {
      if (!(sheetTruncated && stream.destroyed)) {
        throw err;
      }
    }

    if (parts.length === 0) {
      throw new Error('该 Excel 文件未提取到有效单元格内容。');
    }

    const { text, truncated } = truncateText(parts.join('\n\n'));
    return {
      text,
      truncated: truncated || sheetTruncated,
      summary: `${sheetCount} 个工作表 · ${totalRows} 行 · 约 ${text.length} 字`,
    };
  }

  const WorkbookCtor = ExcelJS.Workbook ?? ExcelJS.default?.Workbook;
  if (!WorkbookCtor) {
    throw new Error('Excel 解析组件初始化失败，请先安装依赖：npm install exceljs');
  }
  return parseXlsxFullWorkbook(WorkbookCtor, buffer);
}

export async function parseDocxBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  const mammoth = await import('mammoth');
  const extractRawText = mammoth.extractRawText ?? mammoth.default?.extractRawText;
  if (!extractRawText) {
    throw new Error('Word 解析组件初始化失败，请先安装依赖：npm install mammoth');
  }

  const result = await extractRawText({ buffer });
  if (!result.value || !result.value.trim()) {
    throw new Error('未能从该 Word 文档中提取到文字内容。');
  }

  const { text, truncated } = truncateText(result.value);
  return {
    text,
    truncated,
    summary: `Word 文档 · 约 ${text.length} 字`,
  };
}

export async function parsePdfBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  const unpdf = await import('unpdf');
  const result = await unpdf.extractText(new Uint8Array(buffer), { mergePages: true });
  const rawText = Array.isArray(result.text)
    ? result.text.join('\n\n')
    : String(result.text || '');

  if (!rawText.trim()) {
    throw new Error(
      '未能从该 PDF 提取到文字内容（可能是纯图片扫描件），建议截图后直接粘贴上传给 AI 识别。'
    );
  }

  const { text, truncated } = truncateText(rawText);
  const pageInfo =
    typeof result.totalPages === 'number' && result.totalPages > 0
      ? `${result.totalPages} 页 PDF · `
      : 'PDF 文档 · ';
  return {
    text,
    truncated,
    summary: `${pageInfo}约 ${text.length} 字`,
  };
}

export async function parseDocumentBuffer(params: {
  buffer: Buffer;
  filename: string;
  contentType?: string;
}): Promise<ParsedDocumentResult> {
  const ext = getFileExtension(params.filename);

  if (ext === 'xls') {
    throw new Error('暂不支持旧版 .xls 二进制格式，请在 Excel / WPS 中另存为 .xlsx 或 .csv 后上传。');
  }
  if (ext === 'doc') {
    throw new Error('暂不支持旧版 .doc 二进制格式，请在 Word / WPS 中另存为 .docx 后上传。');
  }

  if (ext === 'xlsx') return parseXlsxBuffer(params.buffer);
  if (ext === 'docx') return parseDocxBuffer(params.buffer);
  if (ext === 'pdf') return parsePdfBuffer(params.buffer);

  if (TEXT_EXTENSIONS.has(ext) || (params.contentType || '').startsWith('text/')) {
    const rawText = params.buffer.toString('utf8').replace(/^\uFEFF/, '');
    if (!rawText.trim()) {
      throw new Error('该文本文件内容为空。');
    }
    const { text, truncated } = truncateText(rawText);
    const lineCount = text.split('\n').length;
    return {
      text,
      truncated,
      summary: `${ext ? ext.toUpperCase() : '文本'} · ${lineCount} 行 · 约 ${text.length} 字`,
    };
  }

  throw new Error(
    `暂不支持 .${ext || '未知'} 格式，目前支持：Excel (.xlsx)、Word (.docx)、PDF (.pdf)、CSV、Markdown、TXT、JSON。`
  );
}
