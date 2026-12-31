import type { BookRowRef } from './book-row.ts';
import type { PICKUP_CONFIG, resolvePickup } from '../../src/core/pickup.ts';
import type { Rules } from '../../src/core/quota.ts';
import type { LibInfoDoc } from '../../src/core/libinfo.ts';
import type { AvailabilityResult, BookCandidate, Library } from '../../src/core/types.ts';

type CoverResult = { url: string | null; source: string | null; isbn13?: string | null };

/** 책 맞추기 규칙이 바뀌면 올린다: 폰이 일주일 갖고 있던 옛 표지·소개 응답을 쓰지 않게 */
const MATCH_VERSION = '2';

export interface AppConfig {
  libraries: Library[];
  pickup: typeof PICKUP_CONFIG;
  rules: Rules;
  links: Record<string, string>;
  /** 소장 확인 소스: site(도서관 홈페이지 실시간, 기본) / data4library / mock */
  source: 'site' | 'data4library' | 'mock';
}

export type Availability = AvailabilityResult & { pickupDecision: ReturnType<typeof resolvePickup> };

/** 서버 주소는 설정값 (APK 로 감싸면 정적 파일과 서버가 다른 곳에 있게 됨) */
export class Api {
  constructor(private base: () => string) {}

  private async get<T>(path: string, params: Record<string, string | null | undefined> = {}): Promise<T> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
    const base = this.base().replace(/\/$/, '');
    const url = `${base}${path}${qs.size ? `?${qs}` : ''}`;
    // 느린 망에서 화면이 기다리지 않게 8초에서 끊는다 (실패하면 화면은 이전 데이터 그대로)
    const res = await fetch(url, { signal: AbortSignal.timeout(path === '/api/availability' || path === '/api/cover' ? 20000 : 8000) }).catch((e: Error) => {
      throw new Error(e.name === 'TimeoutError' ? '서버 응답이 늦어요' : '인터넷 연결을 확인해 주세요');
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok) throw new Error(body?.error ?? `서버 오류 (${res.status})`);
    // 200 인데 우리 서버의 답이 아님 (공용 와이파이 로그인 화면 등)
    if (!body || typeof body !== 'object') throw new Error('서버에 닿지 못했어요. 와이파이 로그인이 필요한지 확인해 주세요');
    return body;
  }

  config() {
    return this.get<AppConfig>('/api/config');
  }
  /** title: 안양에 없는 책이면 의왕 책 상세의 도서소개까지 찾는다 */
  bookIntro(isbn: string, title?: string | null) {
    return this.get<{ description: string | null; source: string | null; url: string | null }>('/api/bookintro', title ? { isbn, title, v: MATCH_VERSION } : { isbn, v: MATCH_VERSION });
  }
  /** 목록에 표지가 없는 책: 안양 → 의왕 → Open Library */
  private covers = new Map<string, { until: number; request: Promise<CoverResult> }>();
  cover(isbn: string, title?: string | null, ref?: BookRowRef, skip?: string) {
    const d = ref?.detail;
    const params = { isbn, title, author: ref?.authors?.[0], reg: !isbn ? ref?.regNo : undefined, detail: !isbn && d ? [d.speciesKey, d.bookKey, d.pubFormCode].join(':') : undefined, skip, v: MATCH_VERSION };
    const key = JSON.stringify([this.base(), params]);
    const cached = this.covers.get(key);
    if (cached && cached.until > Date.now()) return cached.request;
    const request = this.get<CoverResult>('/api/cover', params);
    const entry = { until: Date.now() + 60_000, request };
    if (this.covers.size >= 200) this.covers.delete(this.covers.keys().next().value!);
    this.covers.set(key, entry);
    request.then(r => { if (r.url) entry.until = Date.now() + 3_600_000; }, () => this.covers.delete(key));
    return request;
  }
  libinfo() {
    return this.get<LibInfoDoc>('/api/libinfo');
  }
  /** src 'uiwang': 의왕 도서관에서 찾기 (안양에 없는 퍼플 책) */
  search(q: string, src?: 'uiwang') {
    return this.get<{ source: string; candidates: BookCandidate[] }>('/api/search', src ? { q, src } : { q });
  }
  availability(q: { isbn: string; title?: string | null; authors?: string[]; pickup?: string | null; savedPickup?: string | null; uiwang?: boolean }) {
    return this.get<Availability>('/api/availability', {
      isbn: q.isbn,
      title: q.title,
      authors: q.authors?.join(','),
      pickup: q.pickup,
      savedPickup: q.savedPickup,
      uiwang: q.uiwang ? '1' : null,
    });
  }
}
