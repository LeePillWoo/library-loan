// 상호대차 신청 보내기 (앱 확인 화면 + 자동 신청 공용). 같은 신청이 두 번 들어가지 않게 한다.
// - 도서관이 됐다/안 된다고 분명히 답하면 그대로 끝
// - '로그인하세요'가 돌아오면(신청은 안 들어감) 다시 로그인해 신청 내역에 없는 것을 확인한 뒤 한 번만 더 보낸다
// - 답을 못 받았거나 알아볼 수 없으면 또 보내지 않고 신청 내역만 확인한다. 확인이 안 되면 '모름'으로 남긴다
import type { LibraryAccount } from '../../src/core/account.ts';
import { otherVolume, sameTitle } from '../../src/core/same-book.ts';
import type { ApplyResult, InterloanItem } from '../../src/sources/anyang-mypage.ts';
import { SessionExpired, flow, readInterloans, submitApply, submitUw, withSession, type ApplyPlan, type PrepareResult, type UwPlan } from './library.ts';

export const UNSURE_NOW = '신청됐는지 확인하지 못했어요. 다시 신청하기 전에 내 서재에서 신청 내역을 봐 주세요';
export const EXPIRED_AT_SEND = '신청을 보내는 사이에 로그인이 풀렸어요';
const FOUND = '신청 내역에서 신청된 것을 확인했어요';

export type SendResult = ApplyResult & { fallback?: boolean };

/** 신청 내역에 오늘 이 책 신청이 있는지. 날짜 칸을 못 읽었으면 오늘 것인지 모르므로 '있음'으로 보지 않고 null(모름) */
export function sentToday(list: InterloanItem[] | null, title: string, today: string): boolean | null {
  if (!list) return null;
  const mine = list.filter((i) => i.active && sameTitle(i.title, title) && !otherVolume(i.title, title));
  if (mine.some((i) => i.requestedAt === today)) return true;
  return mine.some((i) => !i.requestedAt) ? null : false;
}

/** 의왕 무인예약·예약 보내기: 한 번만 보낸다. 답을 못 받았거나 알아볼 수 없으면 실패가 아니라 '모름'(unclear) */
export async function sendUwPlan(acc: LibraryAccount, plan: UwPlan): Promise<ApplyResult> {
  const r = await submitUw(acc, plan).catch(() => null);
  return !r || r.unclear ? { ok: false, message: UNSURE_NOW, loginRequired: false, unclear: true } : r;
}

export async function sendInterloan(acc: LibraryAccount, plan: ApplyPlan, book: { title: string; today: string }, prepare: () => Promise<PrepareResult>): Promise<SendResult> {
  const send = async (p: ApplyPlan): Promise<SendResult> => {
    try {
      return await submitApply(acc, p);
    } catch {
      return { ok: false, message: UNSURE_NOW, loginRequired: false, unclear: true };
    }
  };
  const member = plan.member ? plan.fields[plan.member.field] : undefined;
  const check = async () => sentToday(await withSession(acc, () => readInterloans(acc, member)), book.title, book.today);
  const unsure: SendResult = { ok: false, message: UNSURE_NOW, loginRequired: false, unclear: true };

  const first = await send(plan);
  if (!first.loginRequired && !first.unclear) return first;
  let there: boolean | null = null;
  try {
    there = await check();
  } catch (e) {
    // 다시 로그인이 안 됨: 첫 응답이 '로그인하세요'였으면 신청은 안 들어갔다
    if (first.loginRequired && e instanceof SessionExpired) throw e;
  }
  flow('신청 확인', there ? '신청 내역에 있음' : there === false ? '신청 내역에 없음' : '신청 내역으로는 모름');
  if (there) return { ok: true, message: FOUND, loginRequired: false };
  if (!first.loginRequired) return unsure;
  // 신청은 안 들어갔지만 내역을 못 읽어 확실하지 않으면 또 보내지 않는다
  if (there === null) return first;

  const again = await withSession(acc, prepare);
  if (!again.ok) return { ok: false, message: again.reason, loginRequired: false, fallback: again.fallback };
  const fields = member !== undefined && again.plan.member ? { ...again.plan.fields, [again.plan.member.field]: member } : again.plan.fields;
  flow('신청 보냄', '다시 로그인한 뒤 한 번 더');
  const second = await send({ ...again.plan, fields });
  if (!second.unclear) return second;
  return (await check().catch(() => null)) ? { ok: true, message: FOUND, loginRequired: false } : unsure;
}
