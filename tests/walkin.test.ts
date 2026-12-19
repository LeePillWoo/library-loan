import { describe, expect, it } from 'vitest';
import { failReason, walkInGuide } from '../src/core/walkin.ts';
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
