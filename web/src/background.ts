// 앱(APK)의 백그라운드 작업·알림·배터리·공유·글자 읽기(OCR) 플러그인. android/…/BackgroundPlugin.java
// - 주간 자동 신청과 매일 알림 확인은 WorkManager 가 화면 없는 WebView 로 auto.html 을 열어 돌린다(web/src/auto-entry.ts).
// - 이 파일은 앱 화면 쪽에서 예약을 걸고 권한을 묻는 데만 쓴다.
import { registerPlugin } from '@capacitor/core';
import { nextWeeklyAt, type NotifySettings } from '../../src/core/notify.ts';
import type { OcrBox } from '../../src/core/curriculum.ts';

interface BackgroundPlugin {
  schedule(o: { weeklyAt?: number; daily?: boolean }): Promise<void>;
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
  shareFile(o: { name: string; text: string; mime: string }): Promise<void>;
  recognizeText(o: { base64?: string; shared?: boolean }): Promise<{ lines: string[]; boxes?: OcrBox[]; width?: number; height?: number }>;
}
export const Background = registerPlugin<BackgroundPlugin>('Background');

/**
 * 예약을 지금 설정에 맞춘다.
 * - 주간: 신청 요일 hh:mm (알림을 켰거나 자동 신청을 켠 계정이 있을 때)
 * - 매일(12시간마다): 반납 전·도착·반납되면 알려줘 확인 (셋 중 하나라도 켰을 때)
 */
export async function syncSchedule(o: { weekday: number; notify: NotifySettings; anyAuto: boolean; anyAccount?: boolean; season?: boolean }): Promise<void> {
  const weekly = o.notify.weekly || o.anyAuto;
  // 계정이 있으면 하루 한 번 내 서재 갱신, 학원 학생이 있으면 시즌 알림
  const daily = o.notify.due || o.notify.arrival || o.notify.watch || !!o.anyAccount || !!o.season;
  await Background.schedule({ weeklyAt: weekly ? nextWeeklyAt(new Date(), o.weekday, o.notify.hour, o.notify.minute) : 0, daily });
}
