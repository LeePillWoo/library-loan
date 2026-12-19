import { describe, expect, it } from 'vitest';
import {
  arrivalNotice,
  arrivedInterloans,
  dedupe,
  dueNotices,
  nextWeeklyAt,
  watchHit,
  watchNotice,
  weeklyReadyNotice,
} from '../src/core/notify.ts';
import type { InterloanItem, LoanItem } from '../src/sources/anyang-mypage.ts';

const loan = (title: string, dueDate: string): LoanItem => ({ title, library: '석수도서관', loanDate: '2026-12-01', dueDate, overdueDays: 0, status: null });
const il = (title: string, status: string, requestedAt = '2026-12-16'): InterloanItem => ({ title, from: '석수도서관', to: '귀인동 꿈드림작은도서관', requestedAt, status, active: true });

describe('nextWeeklyAt', () => {
  it('같은 요일 아침 전이면 오늘, 지났으면 다음 주', () => {
    // 2026-12-16 은 수요일
    const before = new Date(2026, 11, 16, 7, 0);
    expect(new Date(nextWeeklyAt(before, 3, 9, 0))).toEqual(new Date(2026, 11, 16, 9, 0));
    const after = new Date(2026, 11, 16, 9, 30);
    expect(new Date(nextWeeklyAt(after, 3, 9, 0))).toEqual(new Date(2026, 11, 23, 9, 0));
  });
  it('다른 요일이면 다음 그 요일', () => {
    const sat = new Date(2026, 11, 19, 12, 0);
    expect(new Date(nextWeeklyAt(sat, 3, 8, 30))).toEqual(new Date(2026, 11, 23, 8, 30));
  });
});

describe('알림 내용', () => {
  it('이번 주 책 n권', () => {
    expect(weeklyReadyNotice('2026-12-16', [])).toBeNull();
    const n = weeklyReadyNotice('2026-12-16', ['소년이 온다', '혼모노', '작별하지 않는다', '채식주의자'])!;
    expect(n.title).toBe('이번 주 책 4권 준비됐어요');
    expect(n.text).toBe('소년이 온다 · 혼모노 · 작별하지 않는다 외 1권');
  });

  it('반납 3일 전·1일 전만, 계정마다 묶어서', () => {
    const out = dueNotices('엄마', [loan('가', '2026-12-22'), loan('나', '2026-12-22'), loan('다', '2026-12-20'), loan('라', '2026-12-25')], '2026-12-19');
    expect(out.map((n) => n.title)).toEqual(['엄마 · 반납 3일 전이에요', '엄마 · 반납 내일이에요']);
    expect(out[0]!.text).toBe('가 · 나 (12/22까지)');
  });

  it('상호대차 도착: 상태가 도착 쪽으로 바뀐 것만', () => {
    const prev = [il('가', '신청'), il('나', '도착')];
    const next = [il('가', '도착(수령대기)'), il('나', '도착'), il('다', '발송중')];
    const got = arrivedInterloans(prev, next);
    expect(got.map((i) => i.title)).toEqual(['가']);
    expect(arrivalNotice('첫째', got, '2026-12-19')!.text).toBe('가 → 귀인동 꿈드림작은도서관에서 빌리세요');
    // 처음 읽을 때도 도착이면 알린다
    expect(arrivedInterloans(null, [il('나', '대출대기')]).length).toBe(1);
  });

  it('반납되면 알려줘: 안양 먼저', () => {
    const hit = watchHit(
      [
        { libraryId: 'uiwang-central', state: 'available' },
        { libraryId: 'anyang-seoksu', state: 'available' },
        { libraryId: 'anyang-manan', state: 'onLoan' },
      ],
      [],
    );
    expect(hit?.libraryId).toBe('anyang-seoksu');
    expect(watchHit([{ libraryId: 'anyang-manan', state: 'onLoan' }])).toBeNull();
    expect(watchNotice({ isbn13: '9788936434120', title: '소년이 온다', addedAt: '2026-12-01' }, hit!, '2026-12-19').target).toBe('search:9788936434120');
  });

  it('같은 알림은 두 번 보내지 않는다', () => {
    const n = weeklyReadyNotice('2026-12-16', ['가'])!;
    const a = dedupe([n, n], []);
    expect(a.fresh.length).toBe(1);
    expect(dedupe([n], a.sent).fresh.length).toBe(0);
  });
});
