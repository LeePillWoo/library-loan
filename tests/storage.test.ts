import { describe, expect, it } from 'vitest';
import { DEBUG_DEFAULT, MemoryStore, Repo } from '../web/src/storage.ts';

describe('설정', () => {
  it('디버그 모드는 기본 켜짐', () => {
    expect(new Repo(new MemoryStore()).settings().debug).toBe(DEBUG_DEFAULT);
  });
  it('예전 판의 시험 모드 값은 지우고, 디버그는 기본값으로 한 번 바꾼다', () => {
    const store = new MemoryStore();
    store.set('settings', { testMode: true, testModeReset: true, debug: false, defaultPickupId: 'x' });
    const repo = new Repo(store);
    const s = repo.settings() as unknown as Record<string, unknown>;
    expect(s).toMatchObject({ debug: DEBUG_DEFAULT, defaultPickupId: 'x' });
    expect('testMode' in s).toBe(false);
    expect('testMode' in (store.get('settings') as object)).toBe(false);
    // 그 뒤 사용자가 끄면 그대로 둔다
    repo.saveSettings({ debug: false });
    expect(repo.settings().debug).toBe(false);
  });
});

describe('신청 요일 기본: 수요일 → 화요일 (0.3.30)', () => {
  it('예전 기본(수요일·미지정)은 화요일로 한 번만 옮기고, 직접 고른 요일은 그대로', () => {
    for (const [before, after] of [[3, 2], [null, 2], [4, 4], [1, 1]] as const) {
      const store = new MemoryStore();
      store.set('settings', { routineWeekday: before, debug: true });
      expect(new Repo(store).settings().routineWeekday).toBe(after);
    }
    const store = new MemoryStore();
    store.set('settings', { routineWeekday: 3 });
    const repo = new Repo(store);
    repo.saveSettings({ routineWeekday: 3 });
    expect(new Repo(store).settings().routineWeekday).toBe(3);
  });
  it('처음 설치는 화요일 · 수업 2주 전 · 재시도·시즌 알림 켬', () => {
    const s = new Repo(new MemoryStore()).settings();
    expect(s.leadWeeks).toBe(2);
    expect(s.retryFailed).toBe(true);
    expect(s.seasonNotify).toBe(true);
  });
});

describe('학원 이력 백업', () => {
  it('백업에 이력·별명은 들어가고 학생 이름·전화는 안 들어간다', () => {
    const repo = new Repo(new MemoryStore());
    repo.saveStudents([{ id: 's1', nickname: '첫째', accountId: null, ...({ name: '가짜이름', phone: '01000000000' } as object) } as never]);
    repo.addAcademyVersion({ studentId: 's1', at: '2026-12-19T00:00:00Z', hash: 'h', summary: '처음 1권', books: [] });
    repo.addBookEvents([{ key: 'k', title: '가짜 책', at: '2026-12-19T00:00:00Z', kind: 'curriculum', text: '커리큘럼에 들어옴' }]);
    const text = JSON.stringify(repo.exportAll());
    expect(text).toContain('첫째');
    expect(text).toContain('처음 1권');
    expect(text).not.toContain('가짜이름');
    expect(text).not.toContain('01000000000');
    const other = new Repo(new MemoryStore());
    other.importAll(text, 'overwrite');
    expect(other.academyHistory('s1')).toHaveLength(1);
    expect(other.bookEvents('k')).toHaveLength(1);
  });
});
