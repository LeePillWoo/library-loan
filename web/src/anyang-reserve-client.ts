// 안양 대출예약 보내기 (APK). 홈페이지 '대출예약' 버튼과 같은 요청 하나 (src/sources/anyang-reserve.ts).
// 사용자가 시트에서 '예약 신청'을 한 번 눌렀을 때만 부른다. 보내기 전에 로그인을 확인하고(풀렸으면 다시 로그인), 신청은 한 번만 보낸다.
// 디버그 기록엔 응답 구조만 (도서관 문구·회원 값 없음).
import type { LibraryAccount } from '../../src/core/account.ts';
import type { CopyRef } from '../../src/core/types.ts';
import { anyangReservePlan, parseReserveResult, reserveResultShape, type ReserveResult } from '../../src/sources/anyang-reserve.ts';
import { ANYANG_HOST } from '../../src/sources/anyang-mypage.ts';
import { activate, debugDecision, ensureSession, http, SessionExpired } from './library.ts';
import { withAccountLease } from './account-lease.ts';

export async function sendAnyangReserve(account: LibraryAccount, copy: Pick<CopyRef, 'bookKey' | 'regNo'>): Promise<ReserveResult> {
  const plan = anyangReservePlan(copy);
  if (!plan.url.startsWith(`${ANYANG_HOST}/`)) return { ok: false, message: '안양시 도서관이 아닌 주소로는 보내지 않아요', why: 'unknown', loginRequired: false };
  await ensureSession(account);
  return withAccountLease(account.id, async () => {
    await activate(account);
    let r: Awaited<ReturnType<typeof http>>;
    try {
      r = await http(plan.url, { method: plan.method, data: plan.fields, referer: plan.referer, ajax: true, step: 'reservation', structureOnly: true });
    } catch {
      // 보낸 뒤 응답을 못 받음: 들어갔을 수도 있으니 실패라고 하지 않는다
      return { ok: false, message: '보낸 뒤 도서관 응답을 못 받았어요', why: 'unsure', loginRequired: false };
    }
    const res = parseReserveResult(r.body, r.status);
    debugDecision(`대출예약 응답: ${reserveResultShape(r.body, res)}`);
    // 방금 확인했는데도 로그인 안내가 옴 → 같은 신청을 다시 보내지 않고 알린다
    if (res.loginRequired) throw new SessionExpired();
    return res;
  });
}
