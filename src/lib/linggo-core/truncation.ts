const TRAILING_TRUNCATION_NOTICE_RE =
  /\n*> ⚠️ 本轮回复在生成中途(达到单次输出上限而被截断|意外中断)，以上为已生成内容(?:；如需继续，请发送「继续」。)?\s*$/;

export function extractTruncatedNotice(content: string): {
  body: string;
  truncatedReason: 'length' | 'incomplete' | null;
  noticeText: string | null;
} {
  if (!content) {
    return { body: '', truncatedReason: null, noticeText: null };
  }
  const match = TRAILING_TRUNCATION_NOTICE_RE.exec(content);
  if (!match) {
    return { body: content, truncatedReason: null, noticeText: null };
  }
  const isLength = match[1].includes('上限');
  return {
    body: content.slice(0, match.index).trimEnd(),
    truncatedReason: isLength ? 'length' : 'incomplete',
    noticeText: isLength
      ? '本轮回复达到单次输出上限，以上为已生成内容。'
      : '本轮回复在生成中途意外中断，以上为已生成内容。',
  };
}
