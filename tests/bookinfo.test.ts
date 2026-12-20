import { describe, expect, it } from 'vitest';
import { actionLabel, bookActions, editionOf, minorLabel, pubLine, statusRows } from '../src/core/bookinfo.ts';
import type { Advice, LibraryHolding } from '../src/core/types.ts';

const T = '2026-12-16';
const copy = (callNo: string, state: 'available' | 'onLoan' = 'available') => ({ bookKey: 'k', regNo: 'r', state, dueDate: null, callNo, interloan: true, reserve: true });
const base = { pickupId: 'anyang-manan', myLibraryIds: ['anyang-manan', 'anyang-bisan', 'anyang-seoksu'], today: T, native: true, reading: null };

describe('판 표시', () => {
  it('제목에서 판·장정만', () => {
    expect(editionOf('코스모스 (개정판)')).toBe('개정판');
    expect(editionOf('어린 왕자 리커버 에디션')).toBe('리커버 에디션');
    expect(editionOf('수학의 정석 2판')).toBe('2판');
    expect(editionOf('소년이 온다')).toBeNull();
  });
  it('출판사 · 연도 · 판', () => {
    expect(pubLine({ title: '코스모스 개정판', publisher: '사이언스북스', year: '2010' })).toBe('사이언스북스 · 2010 · 개정판');
    expect(pubLine({ title: '혼모노', publisher: null, year: null })).toBe('');
  });
});

describe('도서관별 상태 줄', () => {
  const holdings: LibraryHolding[] = [
    { libraryId: 'anyang-seoksu', state: 'onLoan', copies: 1, earliestDue: '2026-12-10', waiting: 2 },
    { libraryId: 'anyang-manan', state: 'notOwned' },
    { libraryId: 'anyang-hogye', state: 'notOwned' },
    { libraryId: 'uiwang-naeson', state: 'available', copies: 1, availableCopies: 1 },
    { libraryId: 'anyang-bisan', state: 'available', copies: 2, availableCopies: 1, items: [copy('813.7-한12', 'onLoan'), copy('813.7-한12=2')] },
  ];
  const { rows, hiddenNotOwned } = statusRows(holdings, base.myLibraryIds, T);
  it('안양 먼저, 대출가능 → 대출중 → 미소장, 의왕은 뒤', () => {
    expect(rows.map((r) => r.libraryId)).toEqual(['anyang-bisan', 'anyang-seoksu', 'anyang-manan', 'uiwang-naeson']);
  });
  it('내 도서관이 아닌 미소장은 숫자만', () => {
    expect(hiddenNotOwned).toBe(1);
    expect(rows.find((r) => r.libraryId === 'anyang-manan')!.label).toBe('미소장');
  });
  it('대출가능 권 청구기호, 반납예정일·연체·예약 인원', () => {
    const bisan = rows[0]!;
    expect(bisan).toMatchObject({ tone: 'ok', count: '1/2권', callNo: '813.7-한12=2', due: null });
    expect(rows[1]).toMatchObject({ label: '대출중', due: '2026-12-10', overdue: true, waiting: 2 });
  });
});

describe('할 수 있는 일', () => {
  const avail: LibraryHolding[] = [
    { libraryId: 'anyang-bisan', state: 'available', items: [copy('813')] },
    { libraryId: 'anyang-seoksu', state: 'available' },
  ];
  const interloan: Advice = { kind: 'interloan', sourceLibraryIds: ['anyang-seoksu', 'anyang-bisan'], pickupId: 'anyang-manan', message: '' };

  it('상호대차가 먼저, 내 도서관 순서로 고른 곳', () => {
    const acts = bookActions({ ...base, advice: interloan, holdings: avail });
    expect(acts.map((a) => a.kind)).toEqual(['interloan', 'walkIn', 'addReading']);
    expect(acts[0]).toMatchObject({ primary: true, libraryId: 'anyang-bisan' });
    expect(acts[1]).toMatchObject({ kind: 'walkIn', libraryId: 'anyang-bisan', note: '청구기호 813' });
    expect(acts[2]!.primary).toBe(false);
  });
  it('읽을 목록에 있으면 담기 버튼 없음', () => {
    const acts = bookActions({ ...base, advice: interloan, holdings: avail, reading: { needBy: null } });
    expect(acts.some((a) => a.kind === 'addReading')).toBe(false);
  });
  it('받는 곳에 있으면 직접 빌리기가 할 일', () => {
    const acts = bookActions({ ...base, advice: { kind: 'walkIn', libraryId: 'anyang-manan', message: '' }, holdings: [{ libraryId: 'anyang-manan', state: 'available' }] });
    expect(acts[0]).toMatchObject({ kind: 'walkIn', libraryId: 'anyang-manan', primary: true });
  });
  const onLoan: LibraryHolding[] = [
    { libraryId: 'anyang-manan', state: 'onLoan', earliestDue: '2026-12-20' },
    { libraryId: 'uiwang-naeson', state: 'available' },
    { libraryId: 'uiwang-jungang', state: 'onLoan', earliestDue: '2026-12-22' },
  ];
  const reserve: Advice = { kind: 'reserveAtPickup', pickupId: 'anyang-manan', walkInAlternatives: [], expectedDate: '2026-12-20', message: '' };
  it('안양 대출중: 무인예약대출(앱) → 대출예약, 직접 빌리기엔 책이음 안내', () => {
    const acts = bookActions({ ...base, advice: reserve, holdings: onLoan });
    expect(acts.map((a) => a.kind)).toEqual(['unmanned', 'reservation', 'walkIn', 'addReading']);
    expect(acts[0]).toMatchObject({ libraryId: 'uiwang-naeson', primary: true });
    expect(acts[2]!.note).toContain('책이음');
  });
  it('의왕 예약은 안양·무인예약 모두 안 될 때만 (앱)', () => {
    const allOut = onLoan.map((h) => (h.libraryId === 'uiwang-naeson' ? { ...h, state: 'onLoan' as const } : h));
    expect(bookActions({ ...base, advice: reserve, holdings: allOut }).map((a) => a.kind)).toEqual(['reservation', 'uwReserve', 'addReading']);
    expect(bookActions({ ...base, advice: interloan, holdings: [...avail, ...allOut.slice(1)] }).some((a) => a.kind === 'uwReserve')).toBe(false);
  });
  it('웹에서는 무인예약·의왕 예약 없음', () => {
    const acts = bookActions({ ...base, native: false, advice: reserve, holdings: onLoan });
    expect(acts.map((a) => a.kind)).toEqual(['reservation', 'walkIn', 'addReading']);
  });
  it('읽을 목록 책: 상호대차가 안 되면 큰 버튼 없이 다른 방법(작은 줄)만, 예약도 사람이 고를 수 있음', () => {
    const acts = bookActions({ ...base, advice: reserve, holdings: onLoan, reading: { needBy: null } });
    expect(acts.map((a) => a.kind)).toEqual(['unmanned', 'reservation', 'walkIn']);
    expect(acts.every((a) => a.minor && !a.primary)).toBe(true);
  });
  it('읽을 목록 책: 큰 버튼은 상호대차 하나, 나머지는 작은 줄', () => {
    const holdings = [...avail, { libraryId: 'uiwang-naeson', state: 'available' as const }];
    const acts = bookActions({ ...base, advice: interloan, holdings, reading: { needBy: null } });
    expect(acts.map((a) => [a.kind, a.primary, a.minor])).toEqual([
      ['interloan', true, false],
      ['unmanned', false, true],
      ['walkIn', false, true],
    ]);
  });
  it('읽을 목록 책: 받는 곳에 있으면 직접 빌리기가 큰 버튼', () => {
    const acts = bookActions({ ...base, advice: { kind: 'walkIn', libraryId: 'anyang-manan', message: '' }, holdings: [{ libraryId: 'anyang-manan', state: 'available' }], reading: { needBy: null } });
    expect(acts).toEqual([{ kind: 'walkIn', libraryId: 'anyang-manan', primary: true, minor: false, note: '받는 곳에 있어서 상호대차가 필요 없어요' }]);
  });
  it('읽을 목록 책: 다른 방법이 하나도 없으면 작은 줄 없음', () => {
    const acts = bookActions({ ...base, advice: { kind: 'wishBook', message: '' }, holdings: [{ libraryId: 'anyang-seoksu', state: 'notOwned' }], reading: { needBy: null } });
    expect(acts).toEqual([]);
  });
  it('직접 빌릴 책은 작은 줄을 안 씀', () => {
    expect(bookActions({ ...base, advice: reserve, holdings: onLoan }).some((a) => a.minor)).toBe(false);
  });
  it('아무 데도 없으면 담기만 (primary 없음)', () => {
    const acts = bookActions({ ...base, advice: { kind: 'wishBook', message: '' }, holdings: [] });
    expect(acts).toEqual([{ kind: 'addReading', libraryId: null, primary: false, note: null, minor: false }]);
  });
  it('버튼 글', () => {
    const name = (id: string) => ({ 'uiwang-naeson': '의왕 내손도서관', 'anyang-bisan': '비산도서관' })[id] ?? id;
    expect(actionLabel({ kind: 'unmanned', libraryId: 'uiwang-naeson', primary: true, note: null, minor: false }, name)).toBe('무인예약대출 · 내손도서관');
    expect(actionLabel({ kind: 'interloan', libraryId: 'anyang-bisan', primary: true, note: null, minor: false }, name)).toBe('상호대차 신청 · 비산도서관');
    expect(minorLabel({ kind: 'unmanned', libraryId: 'uiwang-naeson', primary: false, note: null, minor: true }, name)).toBe('무인예약대출 (내손)');
    expect(minorLabel({ kind: 'walkIn', libraryId: 'anyang-bisan', primary: false, note: null, minor: true }, name)).toBe('직접 빌리러 가기 (비산)');
  });
});

describe('책 소개 (키 없이: 안양시립도서관 책소개)', () => {
  it('책 상세 화면의 책소개를 읽는다', async () => {
    const { readFileSync } = await import('node:fs');
    const { parseAnyangBookIntro, anyangDetailUrl } = await import('../src/sources/anyang.ts');
    const intro = parseAnyangBookIntro(readFileSync('tests/fixtures/anyang-book-detail.html', 'utf8'));
    expect(intro).toMatch(/^섬세한 감수성과 치밀한 문장으로/);
    expect(intro).toContain('1980년 5월');
    expect(parseAnyangBookIntro('<html></html>')).toBeNull();
    expect(anyangDetailUrl({ speciesKey: '1', pubFormCode: 'MO', isbn13: '9788936434120' })).toBe(
      'https://lib.anyang.go.kr/intro/menu/10003/program/30001/searchResultDetail.do?speciesKey=1&isbn=9788936434120&pubFormCode=MO',
    );
  });
  it('/api/bookintro: ISBN 만, 하루 캐시', async () => {
    const { createApp } = await import('../src/server/app.ts');
    const app = createApp();
    const bad = await app.request('/api/bookintro?isbn=abc', {}, { MOCK: '1' } as never);
    expect(bad.status).toBe(400);
    const ok = await app.request('/api/bookintro?isbn=9788936434120', {}, { MOCK: '1' } as never);
    expect(ok.headers.get('cache-control')).toContain('86400');
    expect(((await ok.json()) as { description: string }).description).toContain('샘플');
  });
  it('/api/cover: 빈 결과는 1분 캐시, 샘플이면 표지 없음', async () => {
    const { createApp } = await import('../src/server/app.ts');
    const app = createApp();
    expect((await app.request('/api/cover?isbn=abc', {}, { MOCK: '1' } as never)).status).toBe(400);
    const ok = await app.request('/api/cover?isbn=9788936434120&title=%EC%86%8C%EB%85%84', {}, { MOCK: '1' } as never);
    expect(ok.headers.get('cache-control')).toContain('max-age=60');
    expect(await ok.json()).toEqual({ url: null, source: null });
  });
});
