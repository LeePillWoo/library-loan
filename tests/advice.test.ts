import { describe, expect, it } from 'vitest';
import { decideAdvice } from '../src/core/advice.ts';
import type { LibraryHolding } from '../src/core/types.ts';

const TODAY = new Date(2026, 11, 19);
const PICKUP = 'anyang-small-56';
const h = (libraryId: string, state: LibraryHolding['state']): LibraryHolding => ({ libraryId, state });
const decide = (rows: LibraryHolding[], pickup = PICKUP) => decideAdvice(rows, pickup, undefined, TODAY);

describe('decideAdvice', () => {
  it('수령처에 대출가능하면 직접 가서 빌리기', () => {
    const a = decide([h(PICKUP, 'available'), h('anyang-seoksu', 'available')]);
    expect(a.kind).toBe('walkIn');
  });

  it('수령처에 있는데 대출중이면 상호대차 대신 예약, 다른 곳 대출가능은 대안으로', () => {
    const a = decide([h(PICKUP, 'onLoan'), h('anyang-seoksu', 'available')]);
    expect(a.kind).toBe('reserveAtPickup');
    if (a.kind === 'reserveAtPickup') expect(a.walkInAlternatives).toEqual(['anyang-seoksu']);
  });

  it('다른 안양 도서관에 대출가능하면 상호대차', () => {
    const a = decide([h(PICKUP, 'notOwned'), h('anyang-seoksu', 'available'), h('anyang-manan', 'onLoan')]);
    expect(a).toMatchObject({ kind: 'interloan', sourceLibraryIds: ['anyang-seoksu'], pickupId: PICKUP });
  });

  it('휴관 중인 도서관(평촌)의 대출가능은 쓰지 않는다', () => {
    const a = decide([h('anyang-pyeongchon', 'available'), h('anyang-seoksu', 'notOwned')]);
    expect(a.kind).toBe('wishBook');
  });

  it('의왕에만 대출가능하면 책바다/직접 방문', () => {
    const a = decide([h('anyang-seoksu', 'onLoan'), h('uiwang-global', 'available')]);
    expect(a).toMatchObject({ kind: 'uiwangOnly', libraryIds: ['uiwang-global'] });
  });

  it('모두 대출중이면 안양은 예약 제안', () => {
    const a = decide([h('anyang-seoksu', 'onLoan'), h('uiwang-global', 'onLoan')]);
    expect(a).toMatchObject({ kind: 'reserveOrWatch', reservableLibraryIds: ['anyang-seoksu'], watchOnly: false });
  });

  it('의왕에서만 대출중이면 감시만', () => {
    const a = decide([h('anyang-seoksu', 'notOwned'), h('uiwang-global', 'onLoan')]);
    expect(a).toMatchObject({ kind: 'reserveOrWatch', watchOnly: true });
  });

  it('아무 데도 없으면 희망도서', () => {
    const a = decide([h('anyang-seoksu', 'notOwned'), h('uiwang-global', 'notOwned')]);
    expect(a.kind).toBe('wishBook');
  });

  it('조회 못 한 곳이 있으면 희망도서 안내에 재확인 문구', () => {
    const a = decide([h('anyang-seoksu', 'unknown')]);
    expect(a.kind).toBe('wishBook');
    expect(a.message).toContain('한 번 더 확인');
  });
});

describe('반납예정일 안내 (가족 요청: 대출가능 없으면 언제쯤 가능 + 의왕)', () => {
  const d = (libraryId: string, earliestDue: string): LibraryHolding => ({ libraryId, state: 'onLoan', earliestDue });
  it('안양 모두 대출중 → 가장 빠른 반납예정일', () => {
    const a = decide([d('anyang-seoksu', '2026-12-30'), d('anyang-hogye', '2026-12-24')]);
    expect(a).toMatchObject({ kind: 'reserveOrWatch', expectedDate: '2026-12-24' });
    expect(a.message).toContain('12/24');
    expect(a.message).toContain('호계도서관');
  });
  it('안양 대출중 + 의왕 대출가능 → 둘 다 알려줌', () => {
    const a = decide([d('anyang-seoksu', '2026-12-30'), h('uiwang-global', 'available')]);
    expect(a).toMatchObject({ kind: 'uiwangOnly', expectedDate: '2026-12-30' });
    expect(a.message).toContain('12/30');
    expect(a.message).toContain('글로벌도서관');
  });
  it('열람 전용만 있으면 희망도서', () => {
    expect(decide([h('anyang-seoksu', 'unavailable')]).kind).toBe('wishBook');
  });
});

describe('연체된 반납예정일', () => {
  it('지난 날짜보다 다가오는 날짜를 먼저', () => {
    const a = decide([{ libraryId: 'anyang-seoksu', state: 'onLoan', earliestDue: '2026-10-18' }, { libraryId: 'anyang-hogye', state: 'onLoan', earliestDue: '2026-12-28' }]);
    expect(a).toMatchObject({ expectedDate: '2026-12-28' });
  });
  it('모두 지났으면 연체 중이라고', () => {
    const a = decide([{ libraryId: 'anyang-seoksu', state: 'onLoan', earliestDue: '2026-10-18' }]);
    expect(a.message).toContain('연체');
  });
});
