// 책 뒤 ISBN 바코드 스캔 (APK 에서만). 카메라 권한은 처음 누를 때 안드로이드가 묻는다
import { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } from '@capacitor/barcode-scanner';
import { isbnFromBarcode } from '../../src/core/urls.ts';

export type ScanResult = { ok: true; isbn13: string } | { ok: false; reason: 'cancelled' | 'notBook' | 'denied' | 'error'; raw?: string };

export async function scanIsbn(): Promise<ScanResult> {
  try {
    const r = await CapacitorBarcodeScanner.scanBarcode({
      hint: CapacitorBarcodeScannerTypeHint.EAN_13,
      scanInstructions: '책 뒤표지의 바코드(978·979로 시작)를 비춰 주세요',
      cancelButtonAccessibilityLabel: '닫기',
    });
    const raw = r?.ScanResult ?? '';
    if (!raw) return { ok: false, reason: 'cancelled' };
    const isbn13 = isbnFromBarcode(raw);
    return isbn13 ? { ok: true, isbn13 } : { ok: false, reason: 'notBook', raw };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/cancel/i.test(msg)) return { ok: false, reason: 'cancelled' };
    if (/permission|denied|camera/i.test(msg)) return { ok: false, reason: 'denied' };
    return { ok: false, reason: 'error', raw: msg.slice(0, 80) };
  }
}
