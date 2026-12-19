// 업데이트 회귀: 예전 판이 폰에 남긴 저장 형태를 새 코드가 읽어도 계정·로그인 유지·설정이 그대로인지.
// 앞으로 저장 형태를 바꾸면 여기에 그 판의 fixture 를 하나 더 넣는다 (CLAUDE.md '업데이트 보존' 원칙).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MemoryStore, Repo } from '../web/src/storage.ts';
import { accountsToRecheck, trySilentFirst, updateLoginNotice, versionChanged } from '../src/core/session.ts';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/upgrade/v0.3.38-store.json', import.meta.url), 'utf8')) as Record<string, unknown>;

function oldStore() {
  const store = new MemoryStore();
  for (const [k, v] of Object.entries(FIXTURE)) if (!k.startsWith('_')) store.set(k, structuredClone(v));
  return store;
}

describe('0.3.38 → 지금 판 업데이트', () => {
  it('계정·로그인 상태·로그인 유지 표시가 그대로', () => {
    const repo = new Repo(oldStore());
    expect(repo.accounts().map((a) => [a.id, a.nickname, a.sessionState, !!a.autoLogin])).toEqual([
      ['acc1', '엄마', 'ok', true],
      ['acc2', '첫째', 'ok', true],
      ['acc3', '둘째', 'none', false],
    ]);
    expect(repo.accounts()[0]?.status?.loans[0]?.title).toBe('가짜 그림책');
  });

  it('설정을 읽고(마이그레이션) 새 칸을 저장해도 예전 값이 남는다', () => {
    const store = oldStore();
    const repo = new Repo(store);
    expect(repo.isFirstRun()).toBe(false);
    const s = repo.settings();
    expect(s).toMatchObject({ activeAccountId: 'acc2', defaultPickupId: 'gwiin', myLibraryIds: ['seoksu', 'manan'], onlyMyLibraries: true, routineWeekday: 2 });
    expect(s.autoApply.acc1?.enabled).toBe(true);
    repo.saveSettings({ cardSymbology: { acc1: 'code39' }, lastAppVersion: '0.3.52' });
    const again = new Repo(store).settings();
    expect(again).toMatchObject({ activeAccountId: 'acc2', defaultPickupId: 'gwiin', cardSymbology: { acc1: 'code39' }, lastAppVersion: '0.3.52' });
    expect(again.autoApply.acc1?.enabled).toBe(true);
  });

  it('예전 모양의 내 서재(권 번호 없음)로 계정을 갱신해도 계정을 잃지 않는다', () => {
    const store = oldStore();
    const repo = new Repo(store);
    const old = repo.accounts()[0]!.status!;
    expect(() => repo.updateAccount('acc1', { status: { ...old, fetchedAt: '2026-12-19T01:00:00.000Z' }, sessionState: 'ok' })).not.toThrow();
    const after = new Repo(store).accounts();
    expect(after).toHaveLength(3);
    expect(after[0]).toMatchObject({ id: 'acc1', autoLogin: true, sessionState: 'ok' });
  });

  it('새로 생긴 저장 칸(퍼플·대출 이력·학생)은 비어 있어도 기존 계정에 손대지 않는다', () => {
    const store = oldStore();
    const repo = new Repo(store);
    expect(repo.purpleAccounts()).toEqual([]);
    expect(repo.loanHistory()).toEqual([]);
    expect(repo.students()).toHaveLength(1);
    expect(store.get<unknown[]>('accounts')).toHaveLength(3);
  });
});

describe('업데이트 뒤 로그인 다시 확인', () => {
  const accs = new Repo(oldStore()).accounts();

  it('버전이 바뀌었을 때만 (이 값을 처음 적는 판은 계정이 있으면 업데이트로 봄)', () => {
    expect(versionChanged('0.3.51', '0.3.52', true)).toBe(true);
    expect(versionChanged('0.3.52', '0.3.52', true)).toBe(false);
    expect(versionChanged(undefined, '0.3.52', true)).toBe(true);
    expect(versionChanged(undefined, '0.3.52', false)).toBe(false);
    expect(versionChanged('0.3.51', null, true)).toBe(false);
  });

  it('로그인했거나 로그인 유지가 켜진 계정만 다시 확인', () => {
    expect(accountsToRecheck(accs).map((a) => a.id)).toEqual(['acc1', 'acc2']);
  });

  it('다시 로그인이 안 된 계정이 있을 때만 한 번 안내', () => {
    const ids = ['acc1', 'acc2'];
    expect(updateLoginNotice(ids, accs)).toBeNull();
    const lost = accs.map((a) => (a.id === 'acc2' ? { ...a, sessionState: 'expired' as const } : a));
    const n = updateLoginNotice(ids, lost)!;
    expect(n.ids).toEqual(['acc2']);
    expect(n.title).toContain('업데이트로 로그인이 풀렸어요');
    expect(n.body).toContain('첫째');
    expect(n.body).toContain('다시 로그인');
    // 원래 로그인 안 했던 계정은 안내하지 않는다
    expect(updateLoginNotice(ids, accs.map((a) => (a.id === 'acc3' ? { ...a, sessionState: 'expired' as const } : a)))).toBeNull();
  });

  it('로그인 유지 정보가 남아 있으면 비밀번호를 묻기 전에 조용히 먼저 해 본다', () => {
    expect(trySilentFirst({ autoLogin: true }, true)).toBe(true);
    expect(trySilentFirst({ autoLogin: true }, false)).toBe(false);
    expect(trySilentFirst({ autoLogin: false }, true)).toBe(false);
  });
});
