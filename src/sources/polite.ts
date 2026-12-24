// 도서관 사이트에 부담을 주지 않도록: 같은 사이트 요청은 한 줄로 세우고 사이에 간격을 둔다 + 짧은 캐시.
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const UA = 'Mozilla/5.0 (library-loan personal helper; low-frequency)';

export interface PoliteOptions {
  /** 같은 사이트 요청 시작 사이 간격 */
  gapMs?: number;
  /** 사이트가 답하지 않으면 끊는 시간. 앞 요청을 기다리는 것도 이만큼까지만 */
  timeoutMs?: number;
  /** 한 사이트에 줄 세우는 요청 수. 넘으면 바로 거절 (사이트에 몰아 보내지 않음) */
  maxWaiting?: number;
}

export function createPoliteFetch({ gapMs = 800, timeoutMs = 12_000, maxWaiting = 40 }: PoliteOptions = {}): FetchFn {
  const lastAt = new Map<string, number>();
  const queues = new Map<string, Promise<unknown>>();
  /** 줄 선 시각들. Workers 는 손님이 끊으면 finally 가 안 돌 수 있어, 오래된 것은 세지 않는다 */
  const waiting = new Map<string, Set<{ at: number }>>();
  return async (url, init) => {
    const host = new URL(url).host;
    const line = waiting.get(host) ?? new Set();
    waiting.set(host, line);
    for (const w of line) if (Date.now() - w.at > maxWaiting * Math.max(gapMs, 1) + 2 * timeoutMs) line.delete(w);
    if (line.size >= maxWaiting) throw new Error('도서관 홈페이지에 물어볼 게 많이 밀렸어요. 잠시 뒤 다시 해 주세요');
    const me = { at: Date.now() };
    line.add(me);
    const prev = queues.get(host);
    const run = (async () => {
      // 앞 요청이 끝나지 않아도(멈춘 사이트, 중간에 끊긴 손님) 뒤 요청이 영영 막히지 않게
      if (prev) await settledWithin(prev, timeoutMs);
      const at = Math.max(Date.now(), (lastAt.get(host) ?? 0) + gapMs);
      lastAt.set(host, at);
      if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now()));
      try {
        return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': UA, ...(init?.headers ?? {}) } });
      } catch (e) {
        throw (e as Error).name === 'TimeoutError' ? new Error('도서관 홈페이지가 답하지 않아요') : e;
      }
    })();
    queues.set(host, run);
    try {
      return await run;
    } finally {
      line.delete(me);
    }
  };
}

function settledWithin(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    const done = () => {
      clearTimeout(t);
      resolve();
    };
    p.then(done, done);
  });
}

export const politeFetch: FetchFn = createPoliteFetch();

/** 메모리 캐시 (Workers 는 isolate 단위로 유지됨) */
export class TtlCache<T> {
  private m = new Map<string, { at: number; v: T }>();
  constructor(private ttlMs: number, private max = 300) {}
  get(key: string, now = Date.now()): T | undefined {
    const hit = this.m.get(key);
    if (!hit) return undefined;
    if (now - hit.at > this.ttlMs) {
      this.m.delete(key);
      return undefined;
    }
    return hit.v;
  }
  set(key: string, v: T, now = Date.now()) {
    if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value!);
    this.m.set(key, { at: now, v });
  }
  async wrap(key: string, fn: () => Promise<T>, cacheable: (value: T) => boolean = () => true): Promise<T> {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    const v = await fn();
    if (cacheable(v)) this.set(key, v);
    return v;
  }
}
