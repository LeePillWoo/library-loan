// GitHub 릴리스 응답 검사·버전 비교 (순수 함수). 앱 업데이트(web/src/update.ts)가 쓴다
// 태그 규칙: v0.3.<CI 실행 번호>, APK 파일 이름은 항상 library-loan.apk

export const LATEST_RELEASE_API = 'https://api.github.com/repos/LeePillWoo/library-loan/releases/latest';
export const RELEASE_DOWNLOAD_PREFIX = 'https://github.com/LeePillWoo/library-loan/releases/download/';
export const APK_NAME = 'library-loan.apk';
/** 웹·처음 설치용 고정 링크 (항상 최신 릴리스의 APK) */
export const LATEST_APK_URL = 'https://github.com/LeePillWoo/library-loan/releases/latest/download/library-loan.apk';

export interface LatestRelease {
  /** 예: '0.3.12' */
  version: string;
  /** 바뀐 점 (첫 몇 줄) */
  notes: string;
  apkUrl: string;
}

/** '0.3.10' 이 '0.3.9' 보다 크다. a 가 크면 양수 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const pb = b.split('.').map((p) => Number.parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function plainNotes(body: string): string {
  return body
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').trimEnd())
    .filter((l) => l && !/^(바뀐 점|설치)/.test(l) && !/^(인증서|SHA-256)/i.test(l))
    .slice(0, 6)
    .join('\n');
}

/** GitHub API 응답(밖에서 오는 값)을 검사해 최신 릴리스로. 맞지 않으면 null */
export function parseLatestRelease(raw: unknown): LatestRelease | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const d = raw as { tag_name?: unknown; body?: unknown; assets?: unknown; draft?: unknown; prerelease?: unknown };
  if (d.draft === true || d.prerelease === true) return null;
  if (typeof d.tag_name !== 'string' || !/^v\d+(\.\d+){1,3}$/.test(d.tag_name)) return null;
  const assets = Array.isArray(d.assets) ? (d.assets as { name?: unknown; browser_download_url?: unknown }[]) : [];
  const apk = assets.find((a) => a.name === APK_NAME);
  const apkUrl = typeof apk?.browser_download_url === 'string' ? apk.browser_download_url : '';
  if (!apkUrl.startsWith(RELEASE_DOWNLOAD_PREFIX) || !apkUrl.endsWith(`/${APK_NAME}`) || apkUrl.includes('..')) return null;
  return { version: d.tag_name.slice(1), notes: typeof d.body === 'string' ? plainNotes(d.body) : '', apkUrl };
}

