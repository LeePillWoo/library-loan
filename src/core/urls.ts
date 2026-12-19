import rulesJson from '../../config/rules.json' with { type: 'json' };

export const LINKS = rulesJson.links;

/**
 * 안양시 도서관 홈페이지 검색 결과 페이지 주소.
 * ISBN 으로 만드는 게 원칙 (정확히 1건). 한글 검색어는 URLSearchParams 인코딩(공백=+)일 때만 결과가 나왔고,
 * curl 의 %20 인코딩으로는 0건이었다 (docs/VERIFY.md). 그래서 반드시 이 함수로 만든다.
 * 사용자는 이 페이지에서 '소장정보' → '상호대차' 버튼을 직접 누른다.
 */
export function anyangSearchUrl(keyword: string): string {
  const q = keyword.trim();
  const isbn = normalizeIsbn(q);
  const params = new URLSearchParams({
    searchKeyword: isbn ?? q,
    searchType: 'SIMPLE',
    searchManageCode: 'ALL',
  });
  return `${LINKS.anyangSearch}?${params.toString()}`;
}

/** 하이픈·공백 제거 후 10/13자리 ISBN 이면 돌려준다 */
export function normalizeIsbn(s: string): string | null {
  const d = s.replace(/[-\s]/g, '').toUpperCase();
  if (/^\d{13}$/.test(d) || /^\d{9}[\dX]$/.test(d)) return d;
  return null;
}

/** ISBN-10 → ISBN-13 (정보나루는 13자리 사용) */
export function toIsbn13(isbn: string): string | null {
  const d = normalizeIsbn(isbn);
  if (!d) return null;
  if (d.length === 13) return d;
  const core = `978${d.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  return core + String((10 - (sum % 10)) % 10);
}

/** 책 뒤 바코드(EAN-13) 값 → ISBN-13. 978/979 로 시작하고 검증 숫자가 맞을 때만, 아니면 null */
export function isbnFromBarcode(raw: string | null | undefined): string | null {
  const d = (raw ?? '').replace(/\D/g, '');
  if (d.length !== 13 || !/^97[89]/.test(d)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(d[12]) ? d : null;
}
