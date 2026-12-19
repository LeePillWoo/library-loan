import type { PICKUP_CONFIG, resolvePickup } from '../../src/core/pickup.ts';
import type { Rules } from '../../src/core/quota.ts';
import type { LibInfoDoc } from '../../src/core/libinfo.ts';
import type { AvailabilityResult, BookCandidate, Library } from '../../src/core/types.ts';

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
    const res = await fetch(url, { signal: AbortSignal.timeout(path === '/api/availability' ? 20000 : 8000) }).catch((e: Error) => {
      throw new Error(e.name === 'TimeoutError' ? '서버 응답이 늦어요' : '인터넷 연결을 확인해 주세요');
    });
    const body = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `서버 오류 (${res.status})`);
    return body;
  }

  config() {
    return this.get<AppConfig>('/api/config');
  }
  /** title: 안양에 없는 책이면 의왕 책 상세의 도서소개까지 찾는다 */
  bookIntro(isbn: string, title?: string | null) {
    return this.get<{ description: string | null; source: string | null; url: string | null }>('/api/bookintro', title ? { isbn, title } : { isbn });
  }
  /** 목록에 표지가 없는 책: 안양 → 의왕 → Open Library */
  cover(isbn: string, title?: string | null) {
    return this.get<{ url: string | null; source: string | null }>('/api/cover', title ? { isbn, title } : { isbn });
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
