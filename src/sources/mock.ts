import { seoulNoon } from '../core/greeting.ts';
import { toIsoDate } from '../core/libraries.ts';
import type { BookCandidate, HoldingState } from '../core/types.ts';
import type { BookSearch, HoldingLookup } from './index.ts';

/**
 * 키 없이 화면을 돌려 보기 위한 샘플. 실제 소장 정보가 아니다 (화면에 '샘플 데이터' 표시).
 */
export const MOCK_BOOKS: BookCandidate[] = [
  { title: '소년이 온다', authors: ['한강'], publisher: '창비', isbn13: '9788936434120', isbn10: '8936434128', thumbnail: null, year: '2014', description: '(샘플 소개) 1980년 5월 광주를 배경으로, 그날을 살아낸 사람들의 이야기를 여섯 개의 장으로 엮은 장편소설.' },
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

/** 한국 날짜로 n일 뒤 (서버는 UTC 일 수 있음) */
function sampleDay(n: number, now?: Date): string {
  const d = seoulNoon(now);
  d.setDate(d.getDate() + n);
  return toIsoDate(d);
}

/** ISBN·도서관 id 로 정해지는 가짜 상태 (같은 입력 → 항상 같은 결과) */
export const mockHoldings: HoldingLookup = {
  name: 'mock',
  async lookup(lib, isbn13) {
    if (isbn13 === '9790000000001') return { state: 'notOwned' };
    // 의왕 무인예약 화면용: 안양은 모두 대출중, 의왕 내손 비치중(무인예약 가능), 글로벌 대출중
    if (isbn13 === UW_SAMPLE_ISBN) {
      const due = sampleDay(9);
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

/** 샘플 도서관 정보 (MOCK=1): 정기 휴관 요일 + 석수 오늘·사흘 뒤 휴관, 공지 한 건. 화면 확인·스크린샷용 */
export function mockLibInfo(now: Date = new Date()): import('../core/libinfo.ts').LibInfoDoc {
  const iso = (n: number) => sampleDay(n, now);
  return {
    at: now.toISOString(),
    libs: {
      'anyang-seoksu': { off: [[iso(0), '열람실 공사 (샘플)'], [iso(3), '성탄절 (샘플)']] },
      'uiwang-naeson': { geo: [37.38766, 126.98205], hours: '평일 09:00~22:00 / 주말 09:00~18:00 (유아·어린이 글마루 09:00~18:00)' },
      'uiwang-bugok': { hours: '화~토 09:00~18:00', closed: '매주 월, 일요일', days: ['월', '일'], geo: [37.3185, 126.95682] },
    },
    notices: [{ libs: ['anyang-seoksu'], city: 'anyang', title: '석수도서관 열람실 공사에 따른 임시 휴관 안내 (샘플)', date: iso(-2), url: 'https://lib.anyang.go.kr/intro/menu/10037/bbs/20001/bbsPostList.do' }],
  };
}
