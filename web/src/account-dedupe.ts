// 같은 서비스 + 같은 아이디 계정이 둘 생겼으면 하나로 합친다 (앱 시작 때 한 번, 계정 추가·로그인 때).
// 책·이력·아바타·신청 기록은 남는 계정으로 옮기고, 지우는 계정의 보관함 열쇠는 정리한다.
// 저장 열쇠·모양은 그대로(값만 옮김). 아이디는 보관함에서 꺼내 비교만 하고 어디에도 새로 적지 않는다.
import type { LibraryAccount } from '../../src/core/account.ts';
import { duplicateGroups, loginKeyText, mergeAvatarGroups, type AccountKind } from '../../src/core/people.ts';
import type { KeyValueStore, Repo } from './storage.ts';

export interface MergeStep {
  kind: AccountKind;
  keep: string;
  drop: string;
}

/** 보관함 열쇠 (지울 것) */
export interface VaultCleanup {
  library: string[];
  purple: string[];
  academy: string[];
}

const AVATARS = 'family-avatars';

/** 추가 폼에서 저장하기 전에 같은 도서관의 보관함 아이디만 확인한다. */
export async function existingLibraryLogin(
  accounts: LibraryAccount[],
  site: 'anyang' | 'uiwang',
  loginId: string,
  readId: (id: string) => Promise<string | null>,
) {
  if (!loginId.trim()) return;
  const key = loginKeyText(site, loginId);
  for (const a of accounts) {
    if ((a.site ?? 'anyang') !== site || !a.autoLogin) continue;
    const saved = await readId(a.id);
    if (saved && loginKeyText(site, saved) === key) return a;
  }
}

/** 도서관 계정 중 합칠 것. ids: 계정 id → 보관함에 저장된 아이디(자동 로그인 켠 계정만 있음). 같은 도서관끼리만 */
export function libraryMergePlan(accounts: LibraryAccount[], ids: Record<string, string | null>): MergeStep[] {
  const score = (a: LibraryAccount) => (a.sessionState === 'ok' ? 2 : 0) + (a.status ? 1 : 0);
  return duplicateGroups(accounts.map((a) => ({ id: a.id, key: ids[a.id] ? loginKeyText(a.site ?? 'anyang', ids[a.id]!) : null, score: score(a) }))).flatMap((g) =>
    g.drop.map((drop) => ({ kind: (accounts.find((a) => a.id === g.keep)?.site ?? 'anyang') as AccountKind, keep: g.keep, drop })),
  );
}

/** 퍼플·학원: 보관함에서 꺼낸 아이디(학원은 이름+전화)로 합칠 것. secrets: 계정 id → 아이디 (없으면 비교 안 함) */
export function secretMergePlan(kind: 'purple' | 'academy', ids: string[], secrets: Record<string, { login: string; hasPassword?: boolean } | null>, extraScore: (id: string) => number = () => 0): MergeStep[] {
  return duplicateGroups(ids.map((id) => ({ id, key: secrets[id]?.login ? loginKeyText(kind, secrets[id]!.login) : null, score: (secrets[id]?.hasPassword ? 4 : 0) + extraScore(id) }))).flatMap((g) => g.drop.map((drop) => ({ kind, keep: g.keep, drop })));
}

/** 합치기 (저장소만). 지운 계정의 보관함 열쇠를 돌려준다 → 부르는 쪽이 보관함에서 지움 */
export function applyMerge(repo: Repo, store: KeyValueStore, steps: MergeStep[]): VaultCleanup {
  const out: VaultCleanup = { library: [], purple: [], academy: [] };
  for (const { kind, keep, drop } of steps) {
    if (keep === drop) continue;
    if (kind === 'purple') {
      if (!repo.purpleAccounts().some((a) => a.id === keep)) continue;
      const k = repo.purpleAccounts().find((a) => a.id === keep)!;
      const d = repo.purpleAccounts().find((a) => a.id === drop);
      if (!d) continue;
      // 주별 추천: 남는 계정에 없는 주만 옮긴다
      const weeks = repo.purpleWeeks();
      const have = new Set(weeks.filter((w) => w.accountId === keep).map((w) => w.week));
      repo.savePurpleWeeks(weeks.filter((w) => w.accountId !== drop || !have.has(w.week)).map((w) => (w.accountId === drop ? { ...w, accountId: keep } : w)));
      const newer = (d.lastFetchedAt ?? '') > (k.lastFetchedAt ?? '');
      repo.savePurpleAccounts(
        repo
          .purpleAccounts()
          .filter((a) => a.id !== drop)
          .map((a) => (a.id === keep ? { ...a, nickname: a.nickname || d.nickname, autoLogin: a.autoLogin || d.autoLogin, ...(newer ? { lastFetchedAt: d.lastFetchedAt, lastCount: d.lastCount, lastError: d.lastError } : {}) } : a)),
      );
      repo.saveReadingList(repo.readingList().map((i) => (i.source?.kind === 'purple' && i.source.accountId === drop ? { ...i, source: { kind: 'purple', accountId: keep } } : i)));
      out.purple.push(drop);
    } else if (kind === 'academy') {
      const k = repo.students().find((s) => s.id === keep);
      const d = repo.students().find((s) => s.id === drop);
      if (!k || !d) continue;
      repo.saveStudents(
        repo
          .students()
          .filter((s) => s.id !== drop)
          .map((s) => (s.id === keep ? { ...s, accountId: s.accountId ?? d.accountId, dismissed: [...(s.dismissed ?? []), ...(d.dismissed ?? []).filter((x) => !(s.dismissed ?? []).some((y) => JSON.stringify(y) === JSON.stringify(x)))], gaps: s.gaps ?? d.gaps } : s)),
      );
      const hist = store.get<Array<{ studentId: string }>>('academy-history') ?? [];
      store.set('academy-history', hist.map((v) => (v.studentId === drop ? { ...v, studentId: keep } : v)));
      repo.saveReadingList(repo.readingList().map((i) => (i.source?.kind === 'academy' && i.source.studentId === drop ? { ...i, source: { kind: 'academy', studentId: keep } } : i)));
      out.academy.push(drop);
    } else {
      const accs = repo.accounts();
      const k = accs.find((a) => a.id === keep);
      const d = accs.find((a) => a.id === drop);
      if (!k || !d) continue;
      const newer = (d.status?.fetchedAt ?? '') > (k.status?.fetchedAt ?? '');
      repo.saveAccounts(accs.filter((a) => a.id !== drop).map((a) => (a.id === keep ? { ...a, ...(newer && !a.status ? { status: d.status } : {}) } : a)));
      // 대출 이력: 같은 책(제목+대출일)은 하나만
      const seen = new Set<string>();
      const hist = repo
        .loanHistory()
        .map((e) => (e.accountId === drop ? { ...e, accountId: keep } : e))
        .filter((e) => {
          if (e.accountId !== keep) return true;
          const key = `${e.title}|${e.loanDate ?? ''}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      repo.saveLoanHistory(hist);
      store.set('apply-log', repo.applyLog().map((l) => (l.accountId === drop ? { ...l, accountId: keep } : l)));
      const seeded = repo.historySeeded();
      if (seeded.includes(drop)) store.set('loan-history-seeded-v2', [...new Set(seeded.map((x) => (x === drop ? keep : x)))]);
      const s = repo.settings();
      const autoApply = { ...s.autoApply };
      if (autoApply[drop] && !autoApply[keep]) autoApply[keep] = autoApply[drop]!;
      delete autoApply[drop];
      const sym = { ...(s.cardSymbology ?? {}) };
      if (sym[drop] && !sym[keep]) sym[keep] = sym[drop]!;
      delete sym[drop];
      repo.saveSettings({ autoApply, cardSymbology: sym, ...(s.activeAccountId === drop ? { activeAccountId: keep } : {}) });
      repo.saveStudents(repo.students().map((st) => (st.accountId === drop ? { ...st, accountId: keep } : st)));
      out.library.push(drop);
    }
    // 아바타 묶음과 사람 순서
    store.set(AVATARS, mergeAvatarGroups(store.get<Array<{ ids: string[]; icon: string }>>(AVATARS) ?? [], keep, drop));
    const order = repo.settings().personOrder;
    if (order?.includes(drop)) repo.saveSettings({ personOrder: [...new Set(order.map((x) => (x === drop ? keep : x)))] });
  }
  return out;
}
