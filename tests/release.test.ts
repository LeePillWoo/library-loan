import { describe, expect, it } from 'vitest';
import { compareVersions, parseLatestRelease } from '../src/core/release.ts';

const ok = {
  tag_name: 'v0.3.12',
  body: '## 바뀐 점\n업데이트 버튼 추가\n\n인증서 SHA-256: AA:BB',
  assets: [{ name: 'library-loan.apk', browser_download_url: 'https://github.com/LeePillWoo/library-loan/releases/download/v0.3.12/library-loan.apk' }],
};

describe('release', () => {
  it('버전 비교는 자리별 숫자', () => {
    expect(compareVersions('0.3.10', '0.3.9')).toBeGreaterThan(0);
    expect(compareVersions('0.3.2', '0.3.2')).toBe(0);
    expect(compareVersions('0.2.7', '0.3.1')).toBeLessThan(0);
    expect(compareVersions('0.3', '0.3.0')).toBe(0);
  });
  it('정상 릴리스', () => {
    const r = parseLatestRelease(ok)!;
    expect(r.version).toBe('0.3.12');
    expect(r.apkUrl).toContain('/v0.3.12/library-loan.apk');
    expect(r.notes).toBe('업데이트 버튼 추가');
  });
  it('다른 저장소·다른 파일·이상한 태그는 거절', () => {
    const other = { ...ok, assets: [{ name: 'library-loan.apk', browser_download_url: 'https://evil.example/library-loan.apk' }] };
    expect(parseLatestRelease(other)).toBeNull();
    expect(parseLatestRelease({ ...ok, assets: [] })).toBeNull();
    expect(parseLatestRelease({ ...ok, tag_name: 'apk-0.2.7' })).toBeNull();
    expect(parseLatestRelease({ ...ok, prerelease: true })).toBeNull();
    const http = { ...ok, assets: [{ name: 'library-loan.apk', browser_download_url: 'http://github.com/LeePillWoo/library-loan/releases/download/v1/library-loan.apk' }] };
    expect(parseLatestRelease(http)).toBeNull();
    expect(parseLatestRelease(null)).toBeNull();
  });
});
