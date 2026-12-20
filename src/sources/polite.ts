// 도서관 사이트에 부담을 주지 않도록: 같은 사이트 요청은 한 줄로 세우고 사이에 간격을 둔다 + 짧은 캐시.
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const MIN_GAP_MS = 800;
const UA = 'Mozilla/5.0 (library-loan personal helper; low-frequency)';
const lastAt = new Map<string, number>();
const queues = new Map<string, Promise<unknown>>();

export const politeFetch: FetchFn = (url, init) => {
  const host = new URL(url).host;
  const prev = queues.get(host) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const wait = (lastAt.get(host) ?? 0) + MIN_GAP_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastAt.set(host, Date.now());
      return fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init?.headers ?? {}) } });
    });
  queues.set(host, next);
  return next;
};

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
