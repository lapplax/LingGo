declare module 'exceljs' {
  export interface ExcelRow { values: unknown[]; }
  export interface ExcelWorksheet {
    name: string;
    eachRow(options: { includeEmpty?: boolean }, cb: (row: ExcelRow) => void): void;
  }
  export class Workbook {
    worksheets: ExcelWorksheet[];
    xlsx: { load(buffer: ArrayBuffer | Uint8Array | Buffer): Promise<void>; };
  }
  const ExcelJS: { Workbook: typeof Workbook };
  export default ExcelJS;
}
declare module 'mammoth' {
  export function extractRawText(input: { buffer: Buffer }): Promise<{ value: string }>;
  const mammoth: { extractRawText: typeof extractRawText };
  export default mammoth;
}
declare module 'unpdf' {
  export function extractText(data: Uint8Array, opts?: { mergePages?: boolean }): Promise<{ text: string | string[]; totalPages?: number }>;
}
