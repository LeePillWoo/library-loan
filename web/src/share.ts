// 앱(APK)에서 글을 카톡 등으로 보내기 (안드로이드 공유 창). android/…/SharePlugin.java
import { registerPlugin } from '@capacitor/core';

interface SharePlugin {
  text(o: { text: string; title?: string }): Promise<void>;
}
export const Share = registerPlugin<SharePlugin>('Share');
