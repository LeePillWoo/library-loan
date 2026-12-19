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
