import type { BookCandidate, HoldingState } from '../core/types.ts';
import type { BookSearch, HoldingLookup } from './index.ts';

/**
 * 키 없이 화면을 돌려 보기 위한 샘플. 실제 소장 정보가 아니다 (화면에 '샘플 데이터' 표시).
 */
export const MOCK_BOOKS: BookCandidate[] = [
  { title: '소년이 온다', authors: ['한강'], publisher: '창비', isbn13: '9788936434120', isbn10: '8936434128', thumbnail: null, year: '2014' },
  { title: '작별하지 않는다', authors: ['한강'], publisher: '문학동네', isbn13: '9788954682152', isbn10: null, thumbnail: null, year: '2021' },
  { title: '채식주의자', authors: ['한강'], publisher: '창비', isbn13: '9788936434595', isbn10: null, thumbnail: null, year: '2022' },
  { title: '불편한 편의점', authors: ['김호연'], publisher: '나무옆의자', isbn13: '9791161571188', isbn10: null, thumbnail: null, year: '2021' },
  { title: '세이노의 가르침', authors: ['세이노'], publisher: '데이원', isbn13: '9791168473690', isbn10: null, thumbnail: null, year: '2023' },
  { title: '아주 희귀한 책 (샘플: 미소장)', authors: ['샘플'], publisher: null, isbn13: '9790000000001', isbn10: null, thumbnail: null, year: null },
];

export const mockSearch: BookSearch = {
  name: 'mock',
  async search(query) {
    const q = query.replace(/\s+/g, '');
    const hits = MOCK_BOOKS.filter(
      (b) => b.title.replace(/\s+/g, '').includes(q) || b.authors.some((a) => a.includes(q)) || b.isbn13 === q,
    );
    return hits.length ? hits : MOCK_BOOKS.slice(0, 3);
  },
};

/** 샘플: 의왕 내손에서만 빌릴 수 있는 책 (작별하지 않는다) */
export const UW_SAMPLE_ISBN = '9788954682152';

/** ISBN·도서관 id 로 정해지는 가짜 상태 (같은 입력 → 항상 같은 결과) */
export const mockHoldings: HoldingLookup = {
  name: 'mock',
  async lookup(lib, isbn13) {
    if (isbn13 === '9790000000001') return { state: 'notOwned' };
    // 의왕 무인예약 화면용: 안양은 모두 대출중, 의왕 내손 비치중(무인예약 가능), 글로벌 대출중
    if (isbn13 === UW_SAMPLE_ISBN) {
      const due = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
      if (lib.id === 'uiwang-naeson') return { state: 'available', copies: 1, availableCopies: 1, uw: { bookKey: '1000001', recKey: '2000001', publishFormCode: 'BO', libCode: '141043', isbn: isbn13, setYn: 'N' } };
      if (lib.id === 'uiwang-global') return { state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: due };
      if (lib.id.startsWith('uiwang')) return { state: 'notOwned' };
      return { state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: due };
    }
    let h = 0;
    for (const ch of isbn13 + lib.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const states: HoldingState[] = ['available', 'onLoan', 'notOwned', 'notOwned'];
    return { state: states[h % states.length]! };
  },
};
