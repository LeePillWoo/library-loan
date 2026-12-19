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
  /** 바뀐 점 (한 줄에 하나, 전부) */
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

/** 개발 쪽 꼬리표: PR 번호 (#12), 커밋 해시, 공동 작성자·생성 도구 줄 */
const DEV_LINE = /^(co-authored-by|signed-off-by|🤖|generated with|merge (pull request|branch))/i;

/** 한 줄을 가족이 읽을 말로: 마크다운 기호·PR 번호 정리. 빈 문자열이면 버린다 */
function cleanLine(raw: string): string {
  const l = raw
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/^([-*+]|\d+[.)])\s+/, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s*\(#\d+\)/g, '')
    .replace(/\s*\b[0-9a-f]{7,40}\b$/i, '')
    .trim();
  if (!l || /^[-=*_]{3,}$/.test(l) || DEV_LINE.test(l)) return '';
  return l;
}

/**
 * 릴리스 본문 → 앱에 보일 '바뀐 점'만. '## 바뀐 점' 아래부터 다음 '## ' 제목 전까지
 * (설치 안내·서명 인증서 줄은 GitHub 페이지에만). 제목이 없는 옛 본문은 설치 제목 앞까지. 인증서 줄은 어디 있든 뺀다
 */
export function changeNotes(body: string, max = 40): string {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#+\s*바뀐 점/.test(l.trim()));
  let part = lines;
  if (start >= 0) {
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => /^#{1,6}\s/.test(l.trim()));
    part = end >= 0 ? rest.slice(0, end) : rest;
  } else {
    const end = lines.findIndex((l) => /^#+\s*설치/.test(l.trim()));
    if (end >= 0) part = lines.slice(0, end);
  }
  part = part.filter((l) => !/SHA-256|서명 인증서|^\s*인증서|처음 한 번만/i.test(l));
  const out: string[] = [];
  for (const l of part.map(cleanLine)) if (l && !out.includes(l)) out.push(l);
  return out.slice(0, max).join('\n');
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
  return { version: d.tag_name.slice(1), notes: typeof d.body === 'string' ? changeNotes(d.body) : '', apkUrl };
}

