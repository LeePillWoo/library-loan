// 아주 작은 HTML 도우미 (Workers 에서도 돌도록 DOM 파서 없이 문자열로 처리)

const ENTITIES: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&middot;': '·' };

export function text(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (e) => ENTITIES[e] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "2026.12.30" → "2026-12-30" */
export function dotDate(s: string | undefined | null): string | null {
  const m = s?.match(/(\d{4})\.(\d{1,2})\.(\d{1,2})/);
  return m ? `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}` : null;
}

/** 공백·문장부호를 빼고 비교용으로 */
export function normTitle(s: string): string {
  return s
    .split(/\s:\s|\s=\s/)[0]!
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[\s·.,:;!?'"()\-]/g, '')
    .toLowerCase();
}
