// 자동 신청(상호대차·무인예약·예약) 한 번 실행 → 휴대폰 알림 한 건 (순수 함수).
// 주간 실행, 다시 확인해서 바로 신청, 앱의 '지금 신청하기'가 같이 쓴다. 성공이든 실패든 끝나면 반드시 한 건.
// 잠금 화면에 보이므로 도서관 사이트 문구·계정 별명 대신 정해 둔 말만 쓴다 (성공한 책의 '누구'는 사용자가 붙인 별명).
import { appliedNotice, type AppliedBook, type Notice } from './notify.ts';

export type RunReason = 'login' | 'site' | 'paused' | 'blocked' | 'limit' | 'choice' | 'finish' | 'other' | 'off' | 'walkIn' | 'uiwang' | 'none' | 'continue' | 'already';

export interface RunRow {
  title: string;
  done: 'applied' | 'reserved' | 'unmanned' | 'deferred' | 'walkIn' | 'notice' | 'failed' | 'skipped';
  note: string;
  code?: RunReason;
  /** 무엇을 하려던 것인지 (없으면 상호대차) */
  kind?: 'interloan' | 'reservation' | 'unmanned';
}

/** 도서관이 신청을 쉬는 때 (명절·연말연시·점검) */
export const PAUSED = /중지|중단|점검|휴무|신청\s*기간이?\s*아/;

/** 도서관·네트워크가 돌려준 글 → 이유 갈래 */
export function reasonOf(note: string): RunReason {
  if (/앱에서 마무리/.test(note)) return 'finish';
  if (/로그인/.test(note)) return 'login';
  if (PAUSED.test(note)) return 'paused';
  if (/연체|정지/.test(note)) return 'blocked';
  if (/이미|중복/.test(note)) return 'already';
  if (/한도|초과|권까지|권수/.test(note)) return 'limit';
  if (isSiteError(note)) return 'site';
  return 'other';
}
/** 연결 실패·시간 초과·사이트 오류 (자바 예외 이름, 우리 서버 문구 포함) */
export const isSiteError = (note: string) => /소장 확인 실패|조회 실패|fetch|network|time\s*d?\s*out|시간 ?초과|응답이 늦|인터넷 연결|서버 오류|조회 중 오류|HTTP \d|Exception|too_many_redirects/i.test(note);

const okRow = (r: RunRow) => r.done === 'applied' || r.done === 'reserved' || r.done === 'unmanned';
export const rowReason = (r: RunRow): RunReason => r.code ?? (r.done === 'walkIn' ? 'walkIn' : r.done === 'deferred' ? 'none' : reasonOf(r.note));

/** 이유(제목에 붙는 짧은 말)와 다음에 할 일. 위에 있을수록 먼저 알린다 */
const REASONS: Record<RunReason, [why: string, next: string]> = {
  login: ['로그인이 풀렸어요', '눌러서 다시 로그인해 주세요'],
  site: ['도서관 사이트에 연결이 안 됐어요', '내 서재에서 신청됐는지 보고 다시 신청해 주세요'],
  paused: ['도서관이 지금은 신청을 받지 않아요', '도서관 공지를 보고 다시 시작하면 신청해 주세요'],
  blocked: ['연체나 대출 정지가 있어요', '내 서재에서 확인해 주세요'],
  limit: ['신청할 수 있는 권수가 찼어요', '권수가 비면 다시 신청해 주세요'],
  choice: ['맞는 책인지 확인이 필요해요', '읽을 목록에서 골라 주세요'],
  finish: ['받을 도서관을 앱이 못 골랐어요', '앱에서 마무리해 주세요'],
  other: ['도서관에서 신청을 받지 않았어요', '눌러서 이유를 확인해 주세요'],
  off: ['안양 계정의 자동 신청이 꺼져 있어요', '내 서재에서 켜거나 직접 신청해 주세요'],
  walkIn: ['직접 가서 빌릴 수 있어요', '눌러서 도서관을 확인해 주세요'],
  uiwang: ['의왕 도서관에만 있어요', '눌러서 도서관을 확인해 주세요'],
  none: ['빌릴 수 있는 책이 없어요', '빌릴 수 있게 되면 알려 드려요'],
  continue: ['첫 주 책을 이어 읽으면 돼요', '반납 날짜를 확인해 주세요'],
  already: ['이미 신청했거나 빌린 책이에요', '따로 할 일은 없어요'],
};
const ORDER = Object.keys(REASONS) as RunReason[];
const WORD = { interloan: '상호대차', reservation: '예약', unmanned: '무인예약' } as const;

const names = (rows: RunRow[]) => rows.slice(0, 3).map((r) => r.title).join(' · ') + (rows.length > 3 ? ` 외 ${rows.length - 3}권` : '');

export interface RunNoticeInput {
  /** 같은 실행을 두 번 알리지 않는 열쇠 */
  key: string;
  day: string;
  /** 신청 시각 (성공 알림 열쇠) */
  stamp: string;
  rows: RunRow[];
  applied: AppliedBook[];
  needLogin: { accountId: string }[];
  /** 결과 화면 */
  target: string;
}

/** 한 번 실행의 결과 알림 한 건 */
export function runNotice(i: RunNoticeInput): Notice {
  const make = (title: string, text: string, target = i.target): Notice => ({ key: i.key, at: i.day, title, text, target });
  const ok = i.rows.filter(okRow);
  const rest = i.rows.filter((r) => !okRow(r));
  const groups = ORDER.map((code) => ({ code, rows: rest.filter((r) => rowReason(r) === code) })).filter((g) => g.rows.length);
  // '이미 신청함·이어 읽기'는 못 한 것이 아니다
  const missed = groups.filter((g) => g.code !== 'already' && g.code !== 'continue').reduce((n, g) => n + g.rows.length, 0);
  const lines = groups.map((g) => `${names(g.rows)}: ${REASONS[g.code][0]}. ${REASONS[g.code][1]}`);

  if (ok.length) {
    const done = appliedNotice(i.applied, i.day, i.stamp);
    const doneText = done?.text ?? names(ok);
    if (!missed) return { ...make(done?.title ?? `${ok.length}권 신청됐어요`, [doneText, ...lines].join('\n')), target: rest.length ? i.target : (done?.target ?? i.target) };
    return make(`${ok.length}권 신청, ${missed}권은 못 했어요`, [`신청됨: ${doneText}`, ...lines].join('\n'));
  }
  if (!i.rows.length) return make('새로 신청할 책이 없어요', '이번 주 책은 이미 다른 방법으로 신청했어요');
  if (!missed) return make(`새로 신청할 책이 없어요 · ${REASONS[groups[0]!.code][0]}`, names(rest));

  const kinds = new Set(rest.map((r) => r.kind ?? 'interloan'));
  const word = kinds.size === 1 ? WORD[[...kinds][0]!] : '신청';
  const top = groups[0]!;
  const title = `${word} 못 했어요 · ${REASONS[top.code][0]}`;
  const onlyLogin = groups.length === 1 && top.code === 'login' && i.needLogin.length;
  return make(title, groups.length === 1 ? `${names(top.rows)}\n${REASONS[top.code][1]}` : lines.join('\n'), onlyLogin ? `login:${i.needLogin[0]!.accountId}` : i.target);
}

/** 실행이 예외·시간 초과로 끝까지 못 갔을 때 */
export function runErrorNotice(day: string, message: string): Notice {
  const site = isSiteError(message);
  return {
    key: `auto-error:${day}`,
    at: day,
    title: `상호대차 못 했어요 · ${site ? REASONS.site[0] : '실행 중에 멈췄어요'}`,
    text: '내 서재에서 신청됐는지 보고, 안 됐으면 다시 신청해 주세요',
    target: 'library',
  };
}

/** 신청 요일이 지났는데 실행 기록이 없을 때 (폰 꺼짐·절전) — 한 주에 한 번 */
export function runMissedNotice(day: string, week: string): Notice {
  return { key: `auto-missed:${week}`, at: day, title: '이번 주 상호대차를 아직 못 했어요', text: '폰이 꺼져 있었거나 절전 중이었어요. 눌러서 지금 신청해 주세요', target: 'library' };
}
