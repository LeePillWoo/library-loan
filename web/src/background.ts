// 앱(APK)의 백그라운드 작업·알림·배터리·공유·글자 읽기(OCR) 플러그인. android/…/BackgroundPlugin.java
// - 주간 자동 신청과 매일 알림 확인은 WorkManager 가 화면 없는 WebView 로 auto.html 을 열어 돌린다(web/src/auto-entry.ts).
// - 이 파일은 앱 화면 쪽에서 예약을 걸고 권한을 묻는 데만 쓴다.
import { registerPlugin } from '@capacitor/core';
import { nextWeeklyAt, type NotifySettings } from '../../src/core/notify.ts';

/** 퍼플 추천도서 자동 갱신: 다음 월요일 오전 11시 (지금보다 뒤) */
export const nextPurpleAt = (now: Date) => nextWeeklyAt(now, 1, 11, 0);
import type { OcrBox } from '../../src/core/curriculum.ts';

interface BackgroundPlugin {
  schedule(o: { weeklyAt?: number; daily?: boolean; purpleAt?: number }): Promise<void>;
  status(): Promise<{ weeklyAt: number; daily: boolean }>;
  notificationStatus(): Promise<{ granted: boolean }>;
  requestNotifications(): Promise<{ granted: boolean }>;
  batteryStatus(): Promise<{ ignoring: boolean }>;
  openBatterySettings(): Promise<void>;
  takeLaunch(): Promise<{ link: string | null; notice: string | null; text?: string | null; image?: boolean }>;
  /** 안 쓰는 앱 자동 정리(권한 회수·최대 절전) 상태: 'off' 꺼짐 | 'on' 켜짐 | 'unknown' */
  hibernation(): Promise<{ status: 'off' | 'on' | 'unknown' }>;
  openHibernationSettings(): Promise<void>;
  shareText(o: { text: string; title?: string }): Promise<void>;
  /** 폰 알림 하나 (앱 안에서 신청이 된 뒤 등). 누르면 target 으로 */
  postNotice(o: { id: number; title: string; text: string; target?: string | null }): Promise<void>;
  shareFile(o: { name: string; text: string; mime: string }): Promise<void>;
  recognizeText(o: { base64?: string; shared?: boolean }): Promise<{ lines: string[]; boxes?: OcrBox[]; width?: number; height?: number }>;
}
export const Background = registerPlugin<BackgroundPlugin>('Background');

/**
 * 예약을 지금 설정에 맞춘다.
 * - 주간: 신청 요일 hh:mm (알림을 켰거나 자동 신청을 켠 계정이 있을 때)
 * - 매일(12시간마다): 반납 전·도착·반납되면 알려줘 확인 (셋 중 하나라도 켰을 때)
 */
export async function syncSchedule(o: { weekday: number; notify: NotifySettings; anyAuto: boolean; anyAccount?: boolean; season?: boolean; reading?: boolean; purple?: boolean }): Promise<void> {
  const weekly = o.notify.weekly || o.anyAuto;
  // 계정이 있으면 하루 한 번 내 서재 갱신, 학원 학생이 있으면 시즌 알림
  // 읽을 목록 책이 있으면 신청일이 지난 책을 다시 확인한다 (하루 동기화에 얹음)
  const daily = o.notify.due || o.notify.arrival || o.notify.watch || !!o.anyAccount || !!o.season || !!o.reading;
  // 퍼플: 로그인 유지를 켠 퍼플 계정이 있으면 매주 월요일 오전 11시 (기기 현지 시각)
  await Background.schedule({ weeklyAt: weekly ? nextWeeklyAt(new Date(), o.weekday, o.notify.hour, o.notify.minute) : 0, daily, purpleAt: o.purple ? nextPurpleAt(new Date()) : 0 });
}

/** 알림 번호: 같은 열쇠면 같은 번호 (백그라운드 auto-entry 와 같은 계산) */
export const noticeId = (key: string) => {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h % 100000) + 1000;
};
