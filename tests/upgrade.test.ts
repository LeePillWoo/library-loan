// 업데이트 회귀: 예전 판이 폰에 남긴 저장 형태를 새 코드가 읽어도 계정·로그인 유지·설정이 그대로인지.
// 앞으로 저장 형태를 바꾸면 여기에 그 판의 fixture 를 하나 더 넣는다 (CLAUDE.md '업데이트 보존' 원칙).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MemoryStore, Repo } from '../web/src/storage.ts';
import { accountsToRecheck, accountsToRevive, useSavedLogin, updateLoginNotice, versionChanged } from '../src/core/session.ts';
import { dedupe, dueNotices, nextWeeklyAt, noticeName } from '../src/core/notify.ts';
import { findMark } from '../src/core/read-tags.ts';
import { LOGIN_RULE, shouldAutoRelogin, vaultKeys } from '../src/core/login-failure.ts';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/upgrade/v0.3.38-store.json', import.meta.url), 'utf8')) as Record<string, unknown>;

function oldStore() {
  const store = new MemoryStore();
  for (const [k, v] of Object.entries(FIXTURE)) if (!k.startsWith('_')) store.set(k, structuredClone(v));
  return store;
}

it('기존 알림함에서 로그인된 계정과 삭제된 계정을 빼고 계정별 최신 실패만 남긴다', () => {
  const store = new MemoryStore();
  const repo = new Repo(store);
  repo.saveAccounts([{ id: 'a', nickname: '가', sessionState: 'ok' }, { id: 'b', nickname: '나', sessionState: 'expired' }]);
  const latest = { key: 'login:b:2026-12-20', target: 'login:b', at: '2026-12-20', title: '로그인', text: '재시도 실패' };
  const due = { ...latest, key: 'due', target: 'library', text: '반납', read: true };
  store.set('notices', [latest, due, { ...latest, target: 'login:a' }, { ...latest, target: 'login:c' }, { ...latest, key: 'login-problem:b:2026-12-19', at: '2026-12-19' }]);
  expect(new Repo(store).notices()).toEqual([latest, due]);
  const changed = { ...latest, text: '만료' };
  repo.addNotices([changed]);
  expect(repo.notices()).toEqual([changed, due]);
  repo.updateAccount('b', { sessionState: 'ok' });
  expect(store.get('notices')).toEqual([due]);
  repo.addNotices([latest]);
  expect(repo.notices()).toEqual([due]);
});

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
    const at = '2026-12-24T00:00:00Z';
    expect(useSavedLogin({ sessionState: 'expired' }, true)).toBe(true);
    expect(useSavedLogin({ sessionState: 'none' }, true)).toBe(true);
    // 저장된 게 없거나 사이트가 틀렸다고 했거나 거절이 이어져 멈췄으면 입력 창
    expect(useSavedLogin({ sessionState: 'expired' }, false)).toBe(false);
    expect(useSavedLogin({ sessionState: 'expired', loginProblem: { kind: 'password', at, rule: LOGIN_RULE } }, true)).toBe(false);
    expect(useSavedLogin({ sessionState: 'expired' }, true, true)).toBe(false);
    // 예전 규칙이 잘못 적었을 수 있는 '비밀번호 틀림'은 한 번 더 해 본다
    expect(useSavedLogin({ sessionState: 'expired', loginProblem: { kind: 'password', at } }, true)).toBe(true);
    expect(useSavedLogin({ sessionState: 'expired', loginProblem: { kind: 'locked', at, rule: 2 } }, true)).toBe(false);
  });

  it('0.3.147 에서 막힌 안양 계정이 지금 판에서도 막혀 있지 않다 (진짜로 틀렸으면 새 규칙으로 다시 멈춤)', () => {
    const at = '2026-12-30T00:00:00Z';
    const repo = new Repo(oldStore());
    for (const kind of ['password', 'locked', 'password_change'] as const) {
      repo.updateAccount('acc1', { sessionState: 'expired', loginProblem: { kind, at }, loginFail: '전에 막힘' });
      const a = repo.accounts()[0]!;
      expect(accountsToRevive([a])).toHaveLength(1);
      expect(accountsToRecheck([a])).toHaveLength(1);
      expect(useSavedLogin(a, true)).toBe(true);
      expect(shouldAutoRelogin({ ...a, loginProblem: { kind, at, rule: LOGIN_RULE } })).toBe(false);
    }
    expect(repo.accounts()[0]).toMatchObject({ autoLogin: true });
    expect(repo.settings().autoApply.acc1?.enabled).toBe(true);
    // 의왕은 예전 그대로
    expect(shouldAutoRelogin({ sessionState: 'expired', site: 'uiwang', loginProblem: { kind: 'locked', at } })).toBe(false);
  });

  it('앱을 열 때 풀린 채 남은 자동 로그인 계정만 묻지 않고 다시 확인한다', () => {
    const list = [
      { id: 'a', nickname: '가', sessionState: 'expired', autoLogin: true },
      { id: 'b', nickname: '나', sessionState: 'expired', autoLogin: false },
      { id: 'c', nickname: '다', sessionState: 'ok', autoLogin: true },
      { id: 'd', nickname: '라', sessionState: 'expired', autoLogin: true, loginProblem: { kind: 'captcha', at: 'x', rule: 2 } },
    ] as never;
    expect(accountsToRevive(list).map((a) => a.id)).toEqual(['a']);
  });
});

// 0.3.74: 의왕 계정(site: uiwang)이 있는 폰. 로그인 문제 칸(loginProblem)이 새로 생겨도 계정·사이트·로그인 유지가 그대로
const FIXTURE_74 = JSON.parse(readFileSync(new URL('./fixtures/upgrade/v0.3.74-store.json', import.meta.url), 'utf8')) as Record<string, unknown>;
function store74() {
  const store = new MemoryStore();
  for (const [k, v] of Object.entries(FIXTURE_74)) if (!k.startsWith('_')) store.set(k, structuredClone(v));
  return store;
}

describe('0.3.74(의왕 계정 있음) → 지금 판 업데이트', () => {
  it('안양·의왕 계정의 사이트·로그인 유지가 그대로', () => {
    const repo = new Repo(store74());
    expect(repo.accounts().map((a) => [a.id, a.site ?? 'anyang', a.sessionState, !!a.autoLogin, a.loginProblem ?? null])).toEqual([
      ['acc1', 'anyang', 'ok', true, null],
      ['uw1', 'uiwang', 'expired', true, null],
    ]);
  });

  it('업데이트 뒤 다시 확인에 의왕 계정도 들어가고, 예전 계정은 조용한 재로그인을 막지 않는다', () => {
    const accs = new Repo(store74()).accounts();
    expect(accountsToRecheck(accs).map((a) => a.id)).toEqual(['acc1', 'uw1']);
    expect(accs.every((a) => shouldAutoRelogin(a))).toBe(true);
  });

  it('로그인 문제를 적었다 지워도 다른 칸(사이트·내 서재·로그인 유지)은 그대로', () => {
    const store = store74();
    const repo = new Repo(store);
    repo.updateAccount('uw1', { loginProblem: { kind: 'password_change', at: '2026-12-19T06:00:00.000Z', url: null } });
    let uw = new Repo(store).accounts().find((a) => a.id === 'uw1')!;
    expect(uw).toMatchObject({ site: 'uiwang', autoLogin: true, loginProblem: { kind: 'password_change' } });
    // 예전 판이 적은 것(규칙 번호 없음)은 로그인은 된 채 받은 안내일 수 있어 한 번 더 해 본다. 지금 규칙으로 막힌 것은 멈춘다
    expect(shouldAutoRelogin(uw)).toBe(true);
    expect(shouldAutoRelogin({ ...uw, loginProblem: { ...uw.loginProblem!, rule: LOGIN_RULE } })).toBe(false);
    repo.updateAccount('uw1', { loginProblem: null, sessionState: 'ok' });
    uw = new Repo(store).accounts().find((a) => a.id === 'uw1')!;
    expect(uw).toMatchObject({ site: 'uiwang', autoLogin: true, sessionState: 'ok', loginProblem: null });
    expect(new Repo(store).accounts()[0]?.status?.loans[0]?.title).toBe('가짜 그림책');
  });

  it('보관함 열쇠는 계정 id 로만 (안양·의왕 계정이 서로 다른 열쇠, 예전 판과 같은 이름)', () => {
    expect(vaultKeys('acc1')).toEqual({ cookies: 'cookies:acc1', credentials: 'cred:acc1' });
    expect(vaultKeys('uw1').cookies).not.toBe(vaultKeys('acc1').cookies);
  });
});

// 0.3.147 에서 바로 올라온 폰: 읽을 목록·기록·읽음 체크·태그·사람 순서·알림·신청 요일이 그대로 (저장값은 0.3.147 코드로 만든 가짜)
const FIXTURE_147 = JSON.parse(readFileSync(new URL('./fixtures/upgrade/v0.3.147-store.json', import.meta.url), 'utf8')) as Record<string, any>;

describe('0.3.147 → 지금 판 업데이트', () => {
  const store147 = () => {
    const store = new MemoryStore();
    for (const [k, v] of Object.entries(FIXTURE_147)) if (!k.startsWith('_')) store.set(k, structuredClone(v));
    return store;
  };

  it('저장한 것을 그대로 읽는다', () => {
    const repo = new Repo(store147());
    expect(repo.settings()).toMatchObject(FIXTURE_147.settings);
    expect(repo.readingList()).toEqual(FIXTURE_147.reading);
    expect(repo.accounts()).toMatchObject(FIXTURE_147.accounts);
    expect(repo.records()).toEqual(FIXTURE_147.records);
    expect(repo.loanHistory()).toEqual(FIXTURE_147['loan-history']);
    expect(repo.applyLog()).toEqual(FIXTURE_147['apply-log']);
    expect(repo.watch()).toEqual(FIXTURE_147.watch);
    expect(repo.notices()).toEqual(FIXTURE_147.notices);
    expect(repo.noticeSent()).toEqual(FIXTURE_147['notice-sent']);
    expect(repo.arrivals()).toEqual(FIXTURE_147.arrivals);
    expect(repo.students()).toEqual(FIXTURE_147.students);
    expect(repo.purplePicks()).toEqual(FIXTURE_147['purple-picks']);
  });

  it('신청 요일·시각이 그대로라 다음 자동 신청도 같은 때', () => {
    const s = new Repo(store147()).settings();
    const next = new Date(nextWeeklyAt(new Date(2026, 11, 31, 21), s.routineWeekday!, s.notify.hour, s.notify.minute));
    expect([next.getFullYear(), next.getMonth() + 1, next.getDate(), next.getHours(), next.getMinutes()]).toEqual([2027, 1, 7, 7, 30]);
  });

  it('읽음 체크와 태그가 남고, 권별로 고정해도 지워지지 않는다', () => {
    const store = store147();
    const repo = new Repo(store);
    const check = () => {
      expect(findMark(repo.reads(), { title: '가짜 옛날 책' })).toMatchObject({ read: true, readAt: '2026-12-18', tags: ['아들'] });
      expect(findMark(repo.reads(), { title: 'Why? : 우주' })).toMatchObject({ read: true, readAt: '2026-12-27', tags: ['아들', '딸'] });
      expect(repo.reads().tags).toEqual(['아들', '딸', '안 쓰는 태그']);
    };
    check();
    repo.pinReadMarks();
    check();
  });

  it('이미 보낸 반납 알림은 업데이트 뒤 다시 보내지 않는다', () => {
    const repo = new Repo(store147());
    const [mom] = repo.accounts();
    const notes = dueNotices(mom!.nickname, mom!.status!.loans, '2026-12-31', noticeName(mom!, repo.accounts()));
    expect(notes).toHaveLength(1);
    expect(dedupe(notes, repo.noticeSent()).fresh).toEqual([]);
  });
});
