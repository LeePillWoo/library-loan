import { describe, expect, it } from 'vitest';
import { arrivalText, arrivalWindow } from '../src/core/arrival.ts';
import type { Library } from '../src/core/types.ts';

const lib = (closedDays: string[] | null) => ({ id: 'x', name: 'x', city: 'anyang', closedDays }) as unknown as Library;

describe('도착 예상', () => {
  it('주말을 건너뛴다 (금요일 신청)', () => {
    // 2026-12-18 금 → 월21(1) 화22(2) 수23(3) 목24(4) 금25(5)
    expect(arrivalWindow('2026-12-18', lib(null))).toEqual({ from: '2026-12-23', to: '2026-12-25' });
  });
  it('받는 곳 정기 휴관일도 건너뛴다', () => {
    // 2026-12-16 수 → 목17 금18 (월21 휴관) 화22 수23 → 3번째=22, 5번째=24
    expect(arrivalWindow('2026-12-16', lib(['월']))).toEqual({ from: '2026-12-22', to: '2026-12-24' });
  });
  it('문구', () => {
    expect(arrivalText('2026-12-18', lib(null))).toBe('보통 12/23(수)~12/25(금)쯤 도착');
  });
});
