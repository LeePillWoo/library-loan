// 한 번에 한 계정만 도서관과 주고받기.
// 앱의 쿠키 저장소는 하나뿐이라, 한 계정이 내 서재를 읽는 동안 다른 계정(예: 안양 ↔ 의왕)이 쿠키를 지우고 심으면
// 서로의 로그인이 끊긴 것처럼 보인다 (의왕 계정을 추가할 때 안양 로그인까지 풀리던 원인).
// 같은 계정 안에서는 겹쳐 불러도 된다(쿠키가 같다): 재로그인 → 내 서재 읽기처럼 안에서 또 부르면 바로 들어간다.
// 백그라운드 자동 신청(따로 도는 WebView)과의 겹침은 네이티브 LoginSession 의 '한 번에 하나 로그인' 잠금이 맡는다.

let holder: string | null = null;
let depth = 0;
let waiting: Array<() => void> = [];

/** 이 계정 차례가 올 때까지 기다렸다가 fn 을 돌린다. 끝나면(실패해도) 다음 계정 차례 */
export async function withAccountLease<T>(accountId: string, fn: () => Promise<T>): Promise<T> {
  while (holder !== null && holder !== accountId) await new Promise<void>((r) => waiting.push(r));
  holder = accountId;
  depth++;
  try {
    return await fn();
  } finally {
    depth--;
    if (depth === 0) {
      holder = null;
      const wake = waiting;
      waiting = [];
      for (const w of wake) w();
    }
  }
}

/** 지금 도서관과 주고받는 계정 (테스트·진단용) */
export const leaseHolder = () => holder;
