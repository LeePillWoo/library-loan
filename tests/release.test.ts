import { describe, expect, it } from 'vitest';
import { changeNotes, compareVersions, parseLatestRelease } from '../src/core/release.ts';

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
  it('앱에는 바뀐 점만: 설치 안내·인증서·PR 번호·마크다운 기호 빼기', () => {
    const body = [
      '## 바뀐 점',
      "읽을 목록 책의 '다른 방법' 줄 + 도서관 목록 배지 정렬 (#20)",
      '',
      '* 읽을 목록 책: **다른 방법** 한 줄',
      '',
      '',
      '* 도서관 목록 배지 세로 정렬',
      '---------',
      'Co-authored-by: Someone <a@b.c>',
      '',
      '## 설치',
      "처음 한 번만 이 페이지에서 library-loan.apk 를 받아 설치하세요 ('출처를 알 수 없는 앱' 허용 필요).",
      '서명 인증서 SHA-256: bc71c1b7eb6c3208',
    ].join('\r\n');
    expect(changeNotes(body)).toBe("읽을 목록 책의 '다른 방법' 줄 + 도서관 목록 배지 정렬\n읽을 목록 책: 다른 방법 한 줄\n도서관 목록 배지 세로 정렬");
  });
  it('제목 없는 옛 본문도 설치·인증서 줄은 뺀다', () => {
    expect(changeNotes('업데이트 버튼 추가 (#3)\n\n## 설치\n처음 한 번만 받기\n서명 인증서 SHA-256: AA')).toBe('업데이트 버튼 추가');
    expect(changeNotes('고침\n서명 인증서 SHA-256: AA')).toBe('고침');
    expect(changeNotes('a\nb\nc\nd', 2)).toBe('a\nb');
    // 기본은 전부 (긴 릴리스도 앱에서 다 보임)
    const ten = Array.from({ length: 10 }, (_, i) => `- 바뀐 것 ${i + 1}`).join('\n');
    expect(changeNotes(`## 바뀐 점\n${ten}\n\n## 설치\n처음 한 번만`).split('\n')).toHaveLength(10);
  });
});
