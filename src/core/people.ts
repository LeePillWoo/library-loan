// 로그인 관리 화면: 안양·의왕·퍼플·학원 계정을 사람(아바타로 연결한 묶음)별로 모으고, 순서·중복을 다룬다. 순수 함수.

export type AccountKind = 'anyang' | 'uiwang' | 'purple' | 'academy';
export const KIND_LABEL: Record<AccountKind, string> = { anyang: '안양', uiwang: '의왕', purple: '퍼플', academy: '학원' };
const KIND_ORDER: AccountKind[] = ['anyang', 'uiwang', 'purple', 'academy'];

/** 한 계정 (어느 서비스든) */
export interface Identity {
  id: string;
  kind: AccountKind;
  name: string;
}

export interface PersonRow<T extends Identity = Identity> {
  /** 사람을 가리키는 계정 id (순서 저장에 씀: 묶음에서 가장 앞 계정) */
  key: string;
  name: string;
  /** 아바타를 그릴 계정 id */
  faceId: string;
  items: T[];
}

/**
 * 계정들을 사람별로 묶는다. groups = 아바타 '같은 사람' 묶음(family-avatars). 묶음 없는 계정은 혼자 한 사람.
 * 순서: order(사람 key 목록)에 있는 사람 먼저 그 순서로, 나머지는 계정 목록 순서대로.
 * 사람 안에서는 안양·의왕·퍼플·학원 순.
 */
export function groupPeople<T extends Identity>(items: T[], groups: Array<{ ids: string[] }>, order: string[] = []): PersonRow<T>[] {
  const rows: PersonRow<T>[] = [];
  const byId = new Map<string, PersonRow<T>>();
  for (const it of items) {
    const g = groups.find((x) => x.ids.includes(it.id));
    const mate = g?.ids.map((id) => byId.get(id)).find(Boolean);
    if (mate) {
      mate.items.push(it);
      byId.set(it.id, mate);
      continue;
    }
    const row: PersonRow<T> = { key: it.id, name: it.name, faceId: it.id, items: [it] };
    rows.push(row);
    byId.set(it.id, row);
  }
  for (const r of rows) {
    r.items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
    // 이름은 도서관 계정 별명을 먼저 (학원 학생 이름보다 가족이 부르는 이름)
    const lib = r.items.find((x) => x.name.trim());
    if (lib) r.name = lib.name;
  }
  const rank = (r: PersonRow<T>) => {
    const i = Math.min(...r.items.map((x) => order.indexOf(x.id)).filter((n) => n >= 0));
    return Number.isFinite(i) ? i : Infinity;
  };
  return rows.map((r, i) => ({ r, i, k: rank(r) })).sort((a, b) => a.k - b.k || a.i - b.i).map(({ r }) => ({ ...r, key: r.items[0]!.id }));
}

/** 사람 하나를 위·아래로 한 칸 옮긴 새 순서 (사람 key 목록) */
export function movePerson(rows: Array<{ key: string }>, key: string, dir: -1 | 1): string[] {
  const keys = rows.map((r) => r.key);
  const i = keys.indexOf(key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= keys.length) return keys;
  [keys[i], keys[j]] = [keys[j]!, keys[i]!];
  return keys;
}

/** 사람 순서대로 계정 목록을 다시 줄 세운다 (내 서재 칩·퍼플·학생 목록이 같은 순서를 따르게) */
export function sortByPeople<T extends { id: string }>(list: T[], rows: Array<{ items: Array<{ id: string }> }>): T[] {
  const pos = new Map<string, number>();
  rows.forEach((r, i) => r.items.forEach((x) => pos.set(x.id, i)));
  return list.map((x, i) => ({ x, i, k: pos.get(x.id) ?? Infinity })).sort((a, b) => a.k - b.k || a.i - b.i).map(({ x }) => x);
}

/** 같은 이름 계정 구분용 아이디 일부: 앞 2글자 + *** + 끝 1글자 (짧으면 앞 1글자만) */
export function maskLoginId(id: string): string {
  const s = id.trim();
  if (!s) return '';
  const chars = Array.from(s);
  if (chars.length <= 3) return `${chars[0]}***`;
  return `${chars.slice(0, 2).join('')}***${chars[chars.length - 1]}`;
}

/** 같은 서비스 + 같은 아이디를 알아보는 열쇠 (대소문자·앞뒤 공백 무시, 전화는 숫자만) */
export function loginKeyText(kind: AccountKind, loginId: string): string {
  const v = kind === 'academy' ? loginId.replace(/\s+/g, ' ').trim().toLowerCase() : loginId.trim().toLowerCase();
  return `${kind}:${v}`;
}

export interface DupCandidate {
  id: string;
  /** 같은 서비스 + 같은 아이디 열쇠. 없으면 비교하지 않음 */
  key: string | null | undefined;
  /** 남길 계정 고르기: 큰 쪽을 남김 (같으면 목록 앞쪽) */
  score?: number;
}

/** 같은 열쇠 계정 묶음: 남길 것 하나 + 합칠(지울) 것들 */
export function duplicateGroups(list: DupCandidate[]): Array<{ keep: string; drop: string[] }> {
  const by = new Map<string, DupCandidate[]>();
  for (const c of list) {
    if (!c.key) continue;
    by.set(c.key, [...(by.get(c.key) ?? []), c]);
  }
  const out: Array<{ keep: string; drop: string[] }> = [];
  for (const g of by.values()) {
    if (g.length < 2) continue;
    const keep = g.reduce((best, c) => ((c.score ?? 0) > (best.score ?? 0) ? c : best), g[0]!);
    out.push({ keep: keep.id, drop: g.filter((c) => c !== keep).map((c) => c.id) });
  }
  return out;
}

/** 아바타 묶음에서 지운 계정 id 를 남긴 계정으로 바꾼다 (둘이 다른 묶음이면 합친다) */
export function mergeAvatarGroups<G extends { ids: string[]; icon: string }>(groups: G[], keep: string, drop: string): G[] {
  const gk = groups.find((g) => g.ids.includes(keep));
  const gd = groups.find((g) => g.ids.includes(drop));
  if (!gd) return groups;
  if (gk === gd) return groups.map((g) => (g === gd ? { ...g, ids: g.ids.filter((x) => x !== drop) } : g)).filter((g) => g.ids.length);
  const ids = [...new Set([...(gk?.ids ?? [keep]), ...gd.ids.filter((x) => x !== drop)])];
  const icon = gk?.icon || gd.icon;
  return [...groups.filter((g) => g !== gk && g !== gd), { ...(gk ?? gd), ids, icon }].filter((g) => g.ids.length > 1 || g.icon);
}

/** 같은 별명이 둘 이상인 계정 id (화면에서 아이디 일부로 구분해 보여 줌) */
export function sameNameIds(items: Array<{ id: string; kind: AccountKind; name: string }>): Set<string> {
  const count = new Map<string, number>();
  const k = (x: { kind: AccountKind; name: string }) => `${x.kind}:${x.name.trim()}`;
  for (const x of items) count.set(k(x), (count.get(k(x)) ?? 0) + 1);
  return new Set(items.filter((x) => (count.get(k(x)) ?? 0) > 1).map((x) => x.id));
}
