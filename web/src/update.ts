// 앱 업데이트 (학원노트 앱과 같은 방식)
// - GitHub 의 최신 릴리스(태그 v0.3.N, 파일 library-loan.apk)와 지금 앱 버전을 비교
// - APK 는 이 저장소 릴리스 주소에서만 받는다 (네이티브 AppUpdatePlugin.java 도 같은 검사를 한 번 더 함)
// - 내려받은 뒤 안드로이드 설치 화면까지 앱 안에서 연다. 설치는 사용자가 "설치"를 눌러야 한다
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNative } from './library.ts';

import { APK_NAME, LATEST_APK_URL, LATEST_RELEASE_API, compareVersions, parseLatestRelease, type LatestRelease } from '../../src/core/release.ts';
export { APK_NAME, LATEST_APK_URL, compareVersions, type LatestRelease };


export async function fetchLatestRelease(): Promise<LatestRelease> {
  const res = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const r = parseLatestRelease(await res.json());
  if (!r) throw new Error('릴리스 정보를 읽지 못했어요');
  return r;
}

interface AppUpdatePlugin {
  getVersion(): Promise<{ version: string; build: number }>;
  canInstall(): Promise<{ allowed: boolean }>;
  downloadAndInstall(o: { url: string }): Promise<void>;
  addListener(event: 'progress', fn: (p: { percent: number }) => void): Promise<PluginListenerHandle>;
}
const AppUpdate = registerPlugin<AppUpdatePlugin>('AppUpdate');

/** 설치 권한(출처를 알 수 없는 앱)이 없어 설정 화면을 열었을 때의 오류 코드 */
export const NEED_PERMISSION = 'NEED_PERMISSION';

/** 설치된 앱 버전. 웹이면 null */
export async function currentVersion(): Promise<string | null> {
  if (!isNative()) return null;
  try {
    return (await AppUpdate.getVersion()).version;
  } catch {
    return null;
  }
}

export async function canInstall(): Promise<boolean> {
  return (await AppUpdate.canInstall()).allowed;
}

export async function downloadAndInstall(url: string, onProgress: (percent: number) => void): Promise<void> {
  const handle = await AppUpdate.addListener('progress', ({ percent }) => onProgress(percent));
  try {
    await AppUpdate.downloadAndInstall({ url });
  } finally {
    await handle.remove();
  }
}
