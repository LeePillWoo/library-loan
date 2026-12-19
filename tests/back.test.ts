import { describe, expect, it } from 'vitest';
import { backStep, type BackState } from '../web/src/back.ts';

const base: BackState = { sheetOpen: false, openDetails: 0, batch: false, tab: 'search', searchDepth: 0, lastBackAt: 0, now: 100_000 };

describe('뒤로가기', () => {
  it('열린 시트가 먼저, 그다음 펼친 상세', () => {
    expect(backStep({ ...base, sheetOpen: true, openDetails: 2, tab: 'records' })).toBe('closeSheet');
    expect(backStep({ ...base, openDetails: 1, tab: 'settings' })).toBe('closeDetails');
  });
  it('하위 화면 → 이전 화면', () => {
    expect(backStep({ ...base, batch: true, tab: 'reading' })).toBe('leaveBatch');
    expect(backStep({ ...base, searchDepth: 2 })).toBe('searchUp');
  });
  it('다른 탭 → 찾기 탭', () => {
    expect(backStep({ ...base, tab: 'reading' })).toBe('homeTab');
  });
  it('찾기에서: 처음엔 안내, 2초 안에 다시 누르면 종료', () => {
    expect(backStep(base)).toBe('confirmExit');
    expect(backStep({ ...base, lastBackAt: base.now - 1500 })).toBe('exit');
    expect(backStep({ ...base, lastBackAt: base.now - 2500 })).toBe('confirmExit');
  });
});
