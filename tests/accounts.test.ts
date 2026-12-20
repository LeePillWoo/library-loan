// 로그인 관리: 상태 구분(비밀번호 확인 필요 / 풀림), 사람별 묶음·순서, 같은 아이디 계정 합치기 (업데이트 회귀 포함)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MemoryStore, Repo } from '../web/src/storage.ts';
import { applyMerge, existingLibraryLogin, libraryMergePlan, secretMergePlan } from '../web/src/account-dedupe.ts';
import { duplicateGroups, groupPeople, maskLoginId, mergeAvatarGroups, movePerson, sameNameIds, sortByPeople, type Identity } from '../src/core/people.ts';
import { accountLoginStatus, checkedText, purpleFailNotice, purpleLoginIssue, purpleLoginStatus } from '../src/core/session.ts';

describe('도서관 계정 추가 전 중복 확인', () => {
  const first = { id: 'a', nickname: '첫째', sessionState: 'expired' as const, autoLogin: true };
  const read = async () => '  DemoUser ';
  it('기존 안양 계정은 사이트가 생략돼도 공백과 대소문자를 무시해 찾는다', async () => {
    expect(await existingLibraryLogin([first], 'anyang', ' demouSER ', read)).toBe(first);
  });
  it('같은 아이디라도 도서관이 다르면 허용하고 의왕에서는 의왕 계정만 찾는다', async () => {
    const other = { ...first, id: 'b', site: 'uiwang' as const };
    expect(await existingLibraryLogin([first], 'uiwang', 'demouser', read)).toBeUndefined();
    expect(await existingLibraryLogin([first, other], 'uiwang', 'demouser', read)).toBe(other);
  });
  it('다른 아이디, 직접 로그인, 보관함 값이 없는 경우는 차단하지 않는다', async () => {
    expect(await existingLibraryLogin([first], 'anyang', 'other', read)).toBeUndefined();
    expect(await existingLibraryLogin([first], 'anyang', ' ', read)).toBeUndefined();
    expect(await existingLibraryLogin([first], 'anyang', 'demo', async () => null)).toBeUndefined();
  });
});

describe('로그인 상태', () => {
  it('계정 상태 칩', () => {
    expect(accountLoginStatus({ sessionState: 'ok', autoLogin: true })).toBe('ok');
    expect(accountLoginStatus({ sessionState: 'ok', autoLogin: false })).toBe('off');
    expect(accountLoginStatus({ sessionState: 'expired', loginProblem: { kind: 'password', at: 'T' } })).toBe('needPassword');
    // 로그인은 됐고 '바꿀 때가 됐어요' 안내만 있으면 로그인 상태 그대로
    expect(accountLoginStatus({ sessionState: 'ok', autoLogin: true, loginProblem: { kind: 'password_change', at: 'T' } })).toBe('ok');
    expect(accountLoginStatus({ sessionState: 'expired' })).toBe('expired');
    expect(accountLoginStatus({ sessionState: 'none' })).toBe('none');
    expect(accountLoginStatus({ sessionState: 'ok', autoLogin: true }, true)).toBe('checking');
  });

  it('퍼플 실패를 도서관 계정과 같은 말로 (로그인 문제만 "앱 열어 로그인")', () => {
    expect(purpleLoginIssue('need-password')).toBe('needPassword');
    expect(purpleLoginIssue('퍼플 아이디나 비밀번호가 맞지 않아요')).toBe('needPassword');
    expect(purpleLoginIssue('퍼플 로그인이 풀렸어요. 다시 가져와 주세요')).toBe('expired');
    expect(purpleLoginIssue('퍼플 서버에 연결하지 못했어요. 인터넷을 확인해 주세요')).toBeNull();
    const n = purpleFailNotice('need-password', '첫째 · ');
    expect(n.title).toBe('첫째 · 퍼플 · 앱 열어 로그인해 주세요');
    expect(n.text).not.toBe('need-password');
    expect(purpleFailNotice('퍼플 서버 응답 418', '').title).toBe('퍼플 추천도서를 못 가져왔어요');
    expect(purpleLoginStatus({ autoLogin: true, lastFetchedAt: 'x', lastError: '퍼플 아이디나 비밀번호가 맞지 않아요' })).toBe('needPassword');
    expect(purpleLoginStatus({ autoLogin: true, lastFetchedAt: 'x', lastError: '퍼플 서버에 연결하지 못했어요' })).toBe('ok');
    expect(purpleLoginStatus({ autoLogin: false, lastFetchedAt: 'x' })).toBe('off');
    expect(purpleLoginStatus({ autoLogin: true })).toBe('none');
  });

  it('마지막 확인 시각', () => {
    const now = new Date(2026, 11, 19, 15, 0);
    expect(checkedText(new Date(2026, 11, 19, 14, 3).toISOString(), now)).toBe('오늘 14:03');
    expect(checkedText(new Date(2026, 11, 18, 9, 10).toISOString(), now)).toBe('어제 09:10');
    expect(checkedText(new Date(2026, 11, 3, 8, 0).toISOString(), now)).toBe('12/3 08:00');
    expect(checkedText(null, now)).toBe('확인 전');
  });

  it('로그인되면 지난 실패를 지우고 확인 시각을 적는다 (Repo.updateAccount)', () => {
    const repo = new Repo(new MemoryStore());
    repo.saveAccounts([{ id: 'a', nickname: '엄마', sessionState: 'ok' }]);
    repo.updateAccount('a', { sessionState: 'expired', loginFail: '도서관이 로그인을 거절했어요' });
    expect(repo.accounts()[0]).toMatchObject({ sessionState: 'expired', loginFail: '도서관이 로그인을 거절했어요' });
    expect(repo.accounts()[0]!.loginCheckedAt).toBeTruthy();
    repo.updateAccount('a', { sessionState: 'ok' });
    const a = repo.accounts()[0]!;
    expect(a).toMatchObject({ sessionState: 'ok', loginFail: null });
    expect(a.loginCheckedAt).toBeTruthy();
  });
});

describe('사람별 묶음·순서', () => {
  const items: Identity[] = [
    { id: 'a1', kind: 'anyang', name: '엄마' },
    { id: 'a2', kind: 'anyang', name: '첫째' },
    { id: 'u1', kind: 'uiwang', name: '첫째 의왕' },
    { id: 'p1', kind: 'purple', name: '첫째' },
    { id: 's1', kind: 'academy', name: '김가짜' },
  ];
  const groups = [{ ids: ['a2', 'p1', 's1', 'u1'] }];

  it('아바타로 연결한 계정을 한 사람으로, 안양·의왕·퍼플·학원 순', () => {
    const rows = groupPeople(items, groups);
    expect(rows.map((r) => [r.name, r.items.map((x) => x.kind)])).toEqual([
      ['엄마', ['anyang']],
      ['첫째', ['anyang', 'uiwang', 'purple', 'academy']],
    ]);
  });

  it('순서를 바꾸면 저장한 순서대로, 계정 목록도 그 순서로', () => {
    const rows = groupPeople(items, groups);
    const order = movePerson(rows, 'a2', -1);
    expect(order).toEqual(['a2', 'a1']);
    const again = groupPeople(items, groups, order);
    expect(again.map((r) => r.name)).toEqual(['첫째', '엄마']);
    expect(sortByPeople([{ id: 'a1' }, { id: 'a2' }], again).map((x) => x.id)).toEqual(['a2', 'a1']);
    expect(movePerson(again, 'a2', -1)).toEqual(['a2', 'a1']);
  });

  it('끌어 옮긴 순서(사람 key 목록)를 그대로 저장하면 그 순서로 그린다', async () => {
    const { moveItem } = await import('../web/src/drag-sort.ts');
    const three: Identity[] = [...items, { id: 'a3', kind: 'anyang', name: '둘째' }];
    const rows = groupPeople(three, groups);
    expect(rows.map((r) => r.key)).toEqual(['a1', 'a2', 'a3']);
    // 둘째 카드를 맨 위로 끌어 놓음
    const order = moveItem(rows.map((r) => r.key), 2, 0);
    expect(groupPeople(three, groups, order).map((r) => r.name)).toEqual(['둘째', '엄마', '첫째']);
  });

  it('같은 이름 구분: 아이디 일부만', () => {
    expect(maskLoginId('fakekid01')).toBe('fa***1');
    expect(maskLoginId('ab')).toBe('a***');
    expect([...sameNameIds([{ id: 'x', kind: 'purple', name: '첫째' }, { id: 'y', kind: 'purple', name: '첫째 ' }, { id: 'z', kind: 'anyang', name: '첫째' }])]).toEqual(['x', 'y']);
  });

  it('중복 묶음: 점수 큰 쪽을 남긴다', () => {
    expect(duplicateGroups([{ id: 'a', key: 'k' }, { id: 'b', key: 'k', score: 2 }, { id: 'c', key: null }, { id: 'd', key: null }])).toEqual([{ keep: 'b', drop: ['a'] }]);
    expect(mergeAvatarGroups([{ ids: ['x', 'drop'], icon: 'cat' }, { ids: ['keep'], icon: '' }], 'keep', 'drop')).toEqual([{ ids: ['keep', 'x'], icon: 'cat' }]);
  });
});

describe('같은 아이디로 두 번 생긴 계정 합치기 (업데이트 회귀: 중복 fixture)', () => {
  const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/upgrade/duplicates-store.json', import.meta.url), 'utf8')) as Record<string, unknown> & { _secrets: Record<string, { login: string; hasPassword?: boolean }>; _libraryIds: Record<string, string | null> };
  function load() {
    const store = new MemoryStore();
    for (const [k, v] of Object.entries(FIXTURE)) if (!k.startsWith('_')) store.set(k, structuredClone(v));
    return { store, repo: new Repo(store) };
  }

  it('그냥 읽기만 해서는 아무것도 바뀌지 않는다', () => {
    const { repo } = load();
    expect(repo.accounts()).toHaveLength(4);
    expect(repo.purpleAccounts()).toHaveLength(3);
    expect(repo.students()).toHaveLength(2);
  });

  it('합칠 것: 도서관은 저장된 아이디(대소문자·공백 무시), 퍼플은 아이디(대소문자·공백 무시), 학원은 이름+번호', () => {
    const { repo } = load();
    expect(libraryMergePlan(repo.accounts(), FIXTURE._libraryIds)).toEqual([{ kind: 'anyang', keep: 'acc1', drop: 'acc4' }]);
    const s = FIXTURE._secrets;
    expect(secretMergePlan('purple', ['p1', 'p2', 'p3'], s)).toEqual([{ kind: 'purple', keep: 'p1', drop: 'p2' }]);
    expect(secretMergePlan('academy', ['s1', 's2'], s, (id) => (id === 's1' ? 1 : 0))).toEqual([{ kind: 'academy', keep: 's1', drop: 's2' }]);
  });

  it('합치면 책·이력·아바타·설정이 남는 계정으로 옮겨지고, 지울 보관함 열쇠를 돌려준다', () => {
    const { store, repo } = load();
    const s = FIXTURE._secrets;
    const steps = [...libraryMergePlan(repo.accounts(), FIXTURE._libraryIds), ...secretMergePlan('purple', ['p1', 'p2', 'p3'], s), ...secretMergePlan('academy', ['s1', 's2'], s, (id) => (id === 's1' ? 1 : 0))];
    const out = applyMerge(repo, store, steps);
    expect(out).toEqual({ library: ['acc4'], purple: ['p2'], academy: ['s2'] });
    // 도서관: 해시 없는 예전 중복(acc2/acc5)은 그대로 둔다 (사람이 화면에서 고름)
    expect(repo.accounts().map((a) => a.id)).toEqual(['acc1', 'acc2', 'acc5']);
    expect(repo.settings()).toMatchObject({ activeAccountId: 'acc1', personOrder: ['p1', 'acc1'] });
    expect(repo.settings().autoApply.acc1?.enabled).toBe(true);
    expect(repo.settings().autoApply.acc4).toBeUndefined();
    expect(repo.loanHistory().map((e) => [e.accountId, e.title])).toEqual([
      ['acc1', '가짜 그림책'],
      ['acc1', '가짜 동화'],
    ]);
    // 퍼플: 남는 계정에 없는 주만 옮김, 최근 결과·로그인 유지
    expect(repo.purpleAccounts().map((a) => a.id)).toEqual(['p1', 'p3']);
    expect(repo.purpleAccounts()[0]).toMatchObject({ autoLogin: true, lastCount: 5 });
    expect(repo.purpleWeeks().map((w) => [w.accountId, w.week])).toEqual([
      ['p1', '2026-12-14'],
      ['p1', '2026-12-07'],
    ]);
    // 학원
    expect(repo.students().map((x) => x.id)).toEqual(['s1']);
    expect(repo.academyHistory('s1')).toHaveLength(1);
    expect(repo.readingList().map((i) => i.source)).toEqual([
      { kind: 'purple', accountId: 'p1' },
      { kind: 'academy', studentId: 's1' },
    ]);
    // 아바타: 지운 계정 자리를 남는 계정이 이어받음
    const groups = store.get<Array<{ ids: string[]; icon: string }>>('family-avatars')!;
    expect(groups.find((g) => g.ids.includes('p1'))).toMatchObject({ icon: 'cat' });
    expect(groups.find((g) => g.ids.includes('p1'))!.ids).toEqual(expect.arrayContaining(['p1', 'acc1']));
    expect(groups.some((g) => g.ids.includes('p2') || g.ids.includes('s2') || g.ids.includes('acc4'))).toBe(false);
  });

  it('한 번 더 돌려도 그대로 (앱을 다시 켜도 안전)', () => {
    const { store, repo } = load();
    const s = FIXTURE._secrets;
    const steps = () => [...libraryMergePlan(repo.accounts(), FIXTURE._libraryIds), ...secretMergePlan('purple', repo.purpleAccounts().map((a) => a.id), s)];
    applyMerge(repo, store, steps());
    const before = JSON.stringify([repo.accounts(), repo.purpleAccounts(), repo.purpleWeeks()]);
    expect(applyMerge(repo, store, steps())).toEqual({ library: [], purple: [], academy: [] });
    expect(JSON.stringify([repo.accounts(), repo.purpleAccounts(), repo.purpleWeeks()])).toBe(before);
  });
});
