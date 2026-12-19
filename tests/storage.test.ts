import { describe, expect, it } from 'vitest';
import { MemoryStore, Repo } from '../web/src/storage.ts';

describe('설정', () => {
  it('시험 모드는 처음부터 꺼짐', () => {
    expect(new Repo(new MemoryStore()).settings().testMode).toBe(false);
  });
  it('예전 판에서 켜진 채 저장된 시험 모드는 업데이트 뒤 한 번 끈다', () => {
    const store = new MemoryStore();
    store.set('settings', { testMode: true, defaultPickupId: 'x' });
    const repo = new Repo(store);
    expect(repo.settings()).toMatchObject({ testMode: false, defaultPickupId: 'x' });
    // 그 뒤 사용자가 켜면 그대로 둔다
    repo.saveSettings({ testMode: true });
    expect(repo.settings().testMode).toBe(true);
  });
  it('새로 설치한 뒤 켠 시험 모드도 유지', () => {
    const repo = new Repo(new MemoryStore());
    repo.saveSettings({ testMode: true });
    expect(repo.settings().testMode).toBe(true);
  });
});
