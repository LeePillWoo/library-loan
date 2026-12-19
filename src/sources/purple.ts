// 퍼플아카데미 추천도서 (비공식 API 응답 파서, 순수 함수).
// 요청은 앱(APK)이 폰에서 직접 보낸다(web/src/purple-client.ts). 여기서는 응답을 읽고, 디버그 기록에 남길 "구조"만 뽑는다.
// 응답 모양: { data: { list: [{ kplbn, title, author: "Last, First", type: FICTION|NON_FICTION, genre: { name }, ar, lexile,
//   wordCount, coverImageUrl, recommend: 1 복습 | 2 단계 | 3 미션, seriesBadgeNames, insertedAt }] } }
// ISBN·출판사가 없어서 도서관 책은 제목 + 저자 성으로 찾는다(src/core/batch.ts).
import { mask } from './diagnose.ts';

export const PURPLE_API = 'https://app-api.purpleacademy.co.kr';
/** 퍼플 웹 앱 주소. 서버 CORS 가 이 주소만 허용하므로 네이티브 요청에도 Origin·Referer 로 붙인다 */
export const PURPLE_ORIGIN = 'https://app.purpleacademy.co.kr';
export const PURPLE_LIST_PATH = '/recommend-books?status=RECOMMEND&page=1&size=50';

export type PurpleKind = 'review' | 'level' | 'mission';

export interface PurpleBook {
  /** 퍼플 책 번호 (책마다, 학생 정보 아님) */
  kplbn: string;
  title: string;
  /** 'First Last' 로 바꾼 저자 */
  author: string | null;
  /** 도서관 검색 맞추기용 성 (영문 목록은 'DiCamillo, Kate'·'Kate DiCamillo' 둘 다 있어서 성만 보면 된다) */
  surname: string | null;
  fiction: boolean | null;
  genre: string | null;
  ar: number | null;
  lexile: string | null;
  /** 단어 수 (API wordCount). 옛 저장값엔 없을 수 있다 */
  wordCount?: number | null;
  cover: string | null;
  kind: PurpleKind | null;
  series: string[];
  insertedAt: string | null;
}

const KIND: Record<number, PurpleKind> = { 1: 'review', 2: 'level', 3: 'mission' };
export const KIND_LABEL: Record<PurpleKind, string> = { review: '복습', level: '단계', mission: '미션' };

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** 'DiCamillo, Kate' → 'Kate DiCamillo'. 쉼표가 없거나 여러 사람이면 그대로 */
export function authorName(raw: string | null): string | null {
  if (!raw) return null;
  const a = raw.replace(/\s+/g, ' ').trim();
  const parts = a.split(',').map((x) => x.trim());
  if (parts.length === 2 && parts[0] && parts[1] && !/\band\b|&|;/.test(a)) return `${parts[1]} ${parts[0]}`;
  return a;
}

/** 'DiCamillo, Kate' → 'DiCamillo', 'Kate DiCamillo' → 'DiCamillo' */
export function surname(raw: string | null): string | null {
  if (!raw) return null;
  const a = raw.split(/;|&|\band\b/)[0]!.trim();
  if (a.includes(',')) return a.split(',')[0]!.trim() || null;
  const words = a.split(/\s+/).filter(Boolean);
  return words[words.length - 1] ?? null;
}

/** 응답에서 책 목록 배열을 찾는다 (data.list 가 기본, 모양이 조금 바뀌어도 읽게) */
function listOf(o: unknown): unknown[] | null {
  if (Array.isArray(o)) return o;
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  for (const k of ['list', 'items', 'content', 'rows']) if (Array.isArray(r[k])) return r[k] as unknown[];
  if (r.data !== undefined) return listOf(r.data);
  return null;
}

/** 추천도서 응답 → 책 목록. 목록을 못 찾으면 던진다 */
export function parsePurpleList(body: unknown): PurpleBook[] {
  let o = body;
  if (typeof o === 'string') {
    try {
      o = JSON.parse(o);
    } catch {
      throw new Error('퍼플 응답을 읽지 못했어요');
    }
  }
  const list = listOf(o);
  if (!list) throw new Error('퍼플 응답에서 책 목록을 못 찾았어요');
  const out: PurpleBook[] = [];
  const seen = new Set<string>();
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Record<string, unknown>;
    const title = str(r.title)?.replace(/\s+/g, ' ');
    if (!title) continue;
    const kplbn = str(r.kplbn) ?? title;
    if (seen.has(kplbn)) continue;
    seen.add(kplbn);
    const rawAuthor = str(r.author);
    const type = str(r.type)?.toUpperCase() ?? null;
    const genre = r.genre && typeof r.genre === 'object' ? str((r.genre as Record<string, unknown>).name) : str(r.genre);
    const badges = Array.isArray(r.seriesBadgeNames) ? r.seriesBadgeNames.map(str).filter((s): s is string => !!s) : [];
    const cover = str(r.coverImageUrl);
    out.push({
      kplbn,
      title,
      author: authorName(rawAuthor),
      surname: surname(rawAuthor),
      fiction: type === 'FICTION' ? true : type === 'NON_FICTION' || type === 'NONFICTION' ? false : null,
      genre,
      ar: num(r.ar),
      lexile: str(r.lexile),
      wordCount: wordCountOf(r.wordCount ?? r.word_count ?? r.wordcount),
      cover: cover && /^https:\/\//.test(cover) ? cover : null,
      kind: KIND[num(r.recommend) ?? 0] ?? null,
      series: badges,
      insertedAt: str(r.insertedAt),
    });
  }
  return out;
}

/** 단어 수: 양의 정수만 ('1,234' 글자도 읽는다) */
export function wordCountOf(v: unknown): number | null {
  const n = num(typeof v === 'string' ? v.replace(/,/g, '') : v);
  return n != null && n > 0 ? Math.round(n) : null;
}

/** 'WC 1,234' */
export const wcLabel = (n: number) => `WC ${n.toLocaleString('en-US')}`;

/** 카드에 붙일 칩: 복습/단계/미션 · F/NF · 장르 · AR · Lexile · WC */
export function purpleBadges(b: PurpleBook): string[] {
  return [
    b.kind ? KIND_LABEL[b.kind] : null,
    b.fiction === true ? 'F' : b.fiction === false ? 'NF' : null,
    b.genre,
    b.ar != null ? `AR ${b.ar}` : null,
    b.lexile ? `Lexile ${b.lexile}` : null,
    b.wordCount ? wcLabel(b.wordCount) : null,
  ].filter((x): x is string => !!x);
}

/** 퍼플 책 → 여러 권 넣기 카드 입력 (저자는 성만 넘겨 도서관 검색 결과와 맞춘다) */
export function purpleEntries(books: PurpleBook[]) {
  return books.map((b) => ({ raw: b.title, title: b.title, author: b.surname, isbn13: null, publisher: null, memo: b.author ? `${b.author}${b.series.length ? ` · ${b.series.join(', ')}` : ''}` : b.series.join(', ') || null }));
}

// ---------- 디버그 기록 (아이디·이름·토큰은 넣지 않는다) ----------

export interface PurpleShape {
  step: string;
  path: string;
  status: number;
  kind: 'json' | 'html' | 'text' | 'empty';
  length: number;
  messages: string[];
}

/** 객체 열쇠 구조만 (값은 빼고). 배열은 길이와 첫 항목의 열쇠 */
function keysOf(o: unknown, depth = 0): string {
  if (Array.isArray(o)) return `[${o.length}]${o.length && depth < 2 ? keysOf(o[0], depth + 1) : ''}`;
  if (!o || typeof o !== 'object') return '';
  if (depth >= 2) return '{…}';
  return `{${Object.entries(o as Record<string, unknown>)
    .slice(0, 20)
    .map(([k, v]) => `${k}${v && typeof v === 'object' ? keysOf(v, depth + 1) : ''}`)
    .join(',')}}`;
}

/** 이 값들(아이디 등)이 문구에 섞여 있으면 가린다 */
const hide = (s: string, secrets: string[]) => secrets.filter((x) => x && x.length >= 2).reduce((t, x) => t.split(x).join('[아이디]'), s);

/** 응답 한 번 → 디버그 한 줄. 문구는 statusCode·message·error 만, 가려서 */
export function purpleShape(step: string, url: string, status: number, body: string, secrets: string[] = []): PurpleShape {
  const t = (body ?? '').trim();
  let path = '(주소 아님)';
  try {
    const u = new URL(url, PURPLE_API);
    path = `${u.host}${u.pathname}${[...u.searchParams.keys()].length ? `?${[...u.searchParams.keys()].join('&')}` : ''}`;
  } catch {
    /* 그대로 */
  }
  const shape: PurpleShape = { step, path, status, kind: !t ? 'empty' : /^[[{]/.test(t) ? 'json' : /<[a-z!]/i.test(t) ? 'html' : 'text', length: (body ?? '').length, messages: [] };
  if (shape.kind === 'json') {
    try {
      const o = JSON.parse(t) as unknown;
      // 로그인 응답의 사용자 칸은 구조도 남기지 않는다 (열쇠 이름만 최상위)
      shape.messages.push(`구조: ${step === 'login' ? Object.keys((o ?? {}) as object).join(',') : keysOf(o)}`.slice(0, 200));
      if (o && typeof o === 'object') {
        const r = o as Record<string, unknown>;
        for (const k of ['statusCode', 'message', 'error', 'code']) {
          const v = r[k];
          if (typeof v === 'string' || typeof v === 'number') shape.messages.push(`${k}: ${mask(hide(String(v), secrets))}`);
        }
        if (step === 'list') {
          try {
            shape.messages.push(`책 ${parsePurpleList(o).length}권`);
          } catch (e) {
            shape.messages.push((e as Error).message);
          }
        }
      }
    } catch {
      shape.messages.push('JSON 을 읽지 못함');
    }
  } else if (t) shape.messages.push(mask(hide(t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), secrets)).slice(0, 80));
  return shape;
}

/** 응답 코드 → 사용자에게 보일 한 줄 */
export function purpleProblem(status: number, step: 'login' | 'list' | 'refresh'): string {
  if (status === 0) return '퍼플 서버에 연결하지 못했어요. 인터넷을 확인해 주세요';
  if (step === 'login' && (status === 400 || status === 401 || status === 404)) return '퍼플 아이디나 비밀번호가 맞지 않아요';
  if (status === 401) return '퍼플 로그인이 풀렸어요. 다시 가져와 주세요';
  if (status === 403) return '퍼플 서버가 요청을 막았어요 (디버그 기록에 남겼어요)';
  if (status === 429) return '퍼플 서버가 잠시 쉬라고 해요. 조금 뒤에 다시 해 주세요';
  if (status >= 500) return `퍼플 서버에 문제가 있어요 (${status})`;
  return `퍼플 서버 응답 ${status}`;
}
