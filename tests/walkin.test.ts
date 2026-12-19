import { describe, expect, it } from 'vitest';
import { failReason, walkInGuide, walkInOptions } from '../src/core/walkin.ts';
import { LIBRARIES } from '../src/core/libraries.ts';
import { PUBLIC_LIBRARIES } from '../src/core/libraries.ts';

const anyang = PUBLIC_LIBRARIES.filter((l) => l.city === 'anyang' && !l.temporaryClosure);
const uiwang = PUBLIC_LIBRARIES.filter((l) => l.city === 'uiwang');

describe('직접 가서 빌릴 곳', () => {
  it('안양 대출가능 도서관을 내 순서대로, 청구기호와 함께', () => {
    const [a, b] = anyang;
    const g = walkInGuide(
      [
        { libraryId: a!.id, state: 'available', items: [{ bookKey: 'k', regNo: 'r', state: 'available', dueDate: null, callNo: '813.8-가11', interloan: true, reserve: false }] },
        { libraryId: b!.id, state: 'available' },
      ],
      [b!.id, a!.id],
      new Date('2026-12-16T10:00:00'),
    );
    expect(g.kind).toBe('anyang');
    expect(g.text).toContain('대출가능');
  });
  it('안양에 없으면 의왕 (책이음 안내)', () => {
    const g = walkInGuide([{ libraryId: uiwang[0]!.id, state: 'available' }], [], new Date('2026-12-16T10:00:00'));
    expect(g.kind).toBe('uiwang');
    expect(g.detail).toContain('책이음');
  });
  it('모두 대출중이면 가장 빠른 반납예정일', () => {
    const g = walkInGuide(
      [
        { libraryId: anyang[0]!.id, state: 'onLoan', earliestDue: '2026-12-30' },
        { libraryId: anyang[1]!.id, state: 'onLoan', earliestDue: '2026-12-24' },
      ],
      [],
    );
    expect(g.kind).toBe('due');
    expect(g.text).toContain('12/24');
  });
  it('실패 이유', () => {
    expect(failReason('로그인이 풀렸어요')).toContain('로그인');
    expect(failReason('대출 한도 초과')).toContain('권수');
  });
});

describe('직접 빌리러 가기 (walkInOptions)', () => {
  const libs = LIBRARIES;
  const at = (iso: string, hm: string) => new Date(`${iso}T${hm}:00`);
  const H = (id: string, callNo = '813.6-ㅎ123') => ({ libraryId: id, state: 'available' as const, availableCopies: 1, items: [{ bookKey: '1', regNo: 'R', state: 'available' as const, dueDate: null, callNo, interloan: true, reserve: false }] });
  it('지금 열린 곳 → 오늘 닫은 곳, 같으면 내 도서관 순서, 의왕은 책이음 안내', () => {
    // 2027-01-08 금 10시: 만안(금 휴관) 닫음, 석수·비산 열림, 의왕 내손(금 휴관)
    const opts = walkInOptions([H('anyang-manan'), H('anyang-bisan'), H('anyang-seoksu', '911-ㄱ1'), H('uiwang-naeson'), { libraryId: 'anyang-hogye', state: 'onLoan' }], libs, null, ['anyang-manan', 'anyang-seoksu'], at('2027-01-08', '10:00'));
    expect(opts.map((o) => o.libraryId)).toEqual(['anyang-seoksu', 'anyang-bisan', 'anyang-manan', 'uiwang-naeson']);
    expect(opts[0]).toMatchObject({ when: '지금 열려 있어요 · 21:00까지', callNos: ['911-ㄱ1'] });
    expect(opts[2]!.when).toBe('오늘 휴관 · 1/9(토) 9:00에 열어요');
    expect(opts[3]!.note).toContain('책이음');
    // 곧 닫는 내 도서관이 그냥 열린 남의 도서관보다 먼저 (토 16:20, 만안은 17시에 닫음)
    expect(walkInOptions([H('anyang-bisan'), H('anyang-manan')], libs, null, ['anyang-manan'], at('2027-01-09', '16:20')).map((o) => o.libraryId)).toEqual(['anyang-manan', 'anyang-bisan']);
  });
  it('휴관 달력·임시 휴관 반영, 스마트도서관 빼기', () => {
    const doc = { at: 'x', libs: { 'anyang-seoksu': { months: ['2026-12'], off: [['2026-12-22', '열람실공사']] as never } }, notices: [] };
    const opts = walkInOptions([H('anyang-seoksu'), H('anyang-pyeongchon'), H('anyang-beomgye-smart')], libs, doc, [], at('2026-12-22', '10:00'));
    expect(opts.map((o) => o.libraryId)).toEqual(['anyang-seoksu']);
    expect(opts[0]!.when).toBe('오늘 휴관 · 12/23(수) 9:00에 열어요');
  });
  it('열기 전·마감 뒤', () => {
    expect(walkInOptions([H('anyang-seoksu')], libs, null, [], at('2027-01-06', '08:00'))[0]!.when).toBe('오늘 9:00 열어요');
    expect(walkInOptions([H('anyang-seoksu')], libs, null, [], at('2027-01-09', '18:00'))[0]!.when).toBe('오늘은 문 닫았어요 · 1/10(일) 9:00에 열어요');
  });
});
