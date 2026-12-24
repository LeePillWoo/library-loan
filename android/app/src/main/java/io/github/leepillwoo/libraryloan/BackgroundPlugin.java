package io.github.leepillwoo.libraryloan;

import android.Manifest;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import androidx.core.content.IntentCompat;
import androidx.core.content.PackageManagerCompat;
import androidx.core.content.UnusedAppRestrictionsConstants;
import com.google.common.util.concurrent.ListenableFuture;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * 백그라운드 실행 예약·알림 권한·배터리 설정·공유·글자 인식(사진 → 책 제목 줄).
 * - 예약된 일은 BackgroundWorker 가 auto.html 로 한다 (Scheduler)
 * - 글자 인식은 폰 안에서만(ML Kit 한국어, 모델 내장). 사진은 어디에도 저장하지 않는다
 */
@CapacitorPlugin(
    name = "Background",
    permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
)
public class BackgroundPlugin extends Plugin {

    // ---------- 예약 ----------

    /** { weeklyAt: epoch ms (0 = 끔), daily: boolean } */
    @PluginMethod
    public void schedule(PluginCall call) {
        Double weeklyAt = call.getDouble("weeklyAt");
        Boolean daily = call.getBoolean("daily");
        if (weeklyAt != null) Scheduler.weekly(getContext(), weeklyAt.longValue());
        if (daily != null) Scheduler.daily(getContext(), daily);
        Double purpleAt = call.getDouble("purpleAt");
        if (purpleAt != null) Scheduler.purple(getContext(), purpleAt.longValue());
        call.resolve();
    }

    /** 지금 예약 상태 { weeklyAt, daily } */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("weeklyAt", Scheduler.weeklyAt(getContext()));
        ret.put("daily", Scheduler.dailyOn(getContext()));
        ret.put("purpleAt", Scheduler.purpleAt(getContext()));
        call.resolve(ret);
    }

    // ---------- 알림 권한 ----------

    /** { granted: 권한·앱 알림·알림 종류가 모두 켜짐, canAsk: 권한 창을 띄울 수 있음 (영구 거부·종류 꺼짐이면 false → 설정 화면으로) } */
    private JSObject notificationState() {
        JSObject ret = new JSObject();
        ret.put("granted", AutoHost.canNotify(getContext()));
        PermissionState st = Build.VERSION.SDK_INT >= 33 ? getPermissionState("notifications") : PermissionState.GRANTED;
        ret.put("canAsk", st != PermissionState.GRANTED && st != PermissionState.DENIED);
        return ret;
    }

    @PluginMethod
    public void notificationStatus(PluginCall call) {
        call.resolve(notificationState());
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notifCallback");
            return;
        }
        notificationStatus(call);
    }

    @PermissionCallback
    private void notifCallback(PluginCall call) {
        call.resolve(notificationState());
    }

    /** 폰의 이 앱 알림 설정 화면 */
    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context c = getContext();
        try {
            Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            i.putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName());
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("알림 설정을 열지 못했어요");
        }
    }

    // ---------- 안 쓰는 앱 자동 정리 (오래 안 열면 권한 회수·백그라운드 멈춤) ----------

    /** { status: 'off' | 'on' | 'unknown' } */
    @PluginMethod
    public void hibernation(PluginCall call) {
        try {
            ListenableFuture<Integer> f = PackageManagerCompat.getUnusedAppRestrictionsStatus(getContext());
            f.addListener(() -> {
                JSObject ret = new JSObject();
                try {
                    int st = f.get();
                    String v;
                    if (st == UnusedAppRestrictionsConstants.DISABLED || st == UnusedAppRestrictionsConstants.FEATURE_NOT_AVAILABLE) v = "off";
                    else if (st == UnusedAppRestrictionsConstants.ERROR) v = "unknown";
                    else v = "on";
                    ret.put("status", v);
                } catch (Exception e) {
                    ret.put("status", "unknown");
                }
                call.resolve(ret);
            }, ContextCompat.getMainExecutor(getContext()));
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("status", "unknown");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void openHibernationSettings(PluginCall call) {
        Context c = getContext();
        try {
            Intent i = IntentCompat.createManageUnusedAppRestrictionsIntent(c, c.getPackageName());
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            call.resolve();
            return;
        } catch (Exception ignored) {}
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("설정 화면을 열 수 없어요");
        }
    }

    // ---------- 배터리 최적화 ----------

    @PluginMethod
    public void batteryStatus(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        JSObject ret = new JSObject();
        ret.put("ignoring", pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Context c = getContext();
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + c.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            call.resolve();
            return;
        } catch (Exception ignored) {}
        try {
            Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("배터리 설정을 열지 못했어요");
        }
    }

    // ---------- 앱을 연 이유 (딥링크·알림) ----------

    @PluginMethod
    public void takeLaunch(PluginCall call) {
        String[] got = MainActivity.takeLaunch();
        JSObject ret = new JSObject();
        ret.put("link", got[0] == null ? JSObject.NULL : got[0]);
        ret.put("notice", got[1] == null ? JSObject.NULL : got[1]);
        ret.put("text", got[2] == null ? JSObject.NULL : got[2]);
        ret.put("image", got[3] != null);
        call.resolve(ret);
    }

    // ---------- 앱에서 바로 알림 (앱 안에서 신청이 된 뒤 '신청됐어요' 등) ----------

    @PluginMethod
    public void postNotice(PluginCall call) {
        int id = call.getInt("id", 1);
        String title = call.getString("title", "도서관 알림");
        String text = call.getString("text", "");
        String target = call.getString("target");
        AutoHost.post(getContext(), id, title, text, target);
        call.resolve();
    }

    // ---------- 공유 ----------

    @PluginMethod
    public void shareText(PluginCall call) {
        String text = call.getString("text");
        if (text == null) {
            call.reject("text 필요");
            return;
        }
        String title = call.getString("title");
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, text);
        if (title != null) send.putExtra(Intent.EXTRA_SUBJECT, title);
        try {
            getActivity().startActivity(Intent.createChooser(send, title));
            call.resolve();
        } catch (Exception e) {
            call.reject("공유하지 못했어요");
        }
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String name = call.getString("name", "library-loan.txt");
        String text = call.getString("text");
        String mime = call.getString("mime", "text/plain");
        if (text == null) {
            call.reject("text 필요");
            return;
        }
        if (mime == null || !mime.matches("[a-z]+/[a-z0-9.+-]+")) mime = "text/plain";
        String safe = (name == null ? "" : name).replaceAll("[^0-9A-Za-z가-힣._-]", "_");
        while (safe.startsWith(".")) safe = safe.substring(1);
        if (safe.isEmpty()) safe = "library-loan.txt";
        if (safe.length() > 80) safe = safe.substring(safe.length() - 80);
        try {
            Context c = getContext();
            File dir = new File(c.getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("폴더");
            File file = new File(dir, safe);
            try (OutputStream out = new FileOutputStream(file)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.setClipData(ClipData.newRawUri(safe, uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, safe);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("파일로 공유하지 못했어요");
        }
    }

    // ---------- 글자 인식 (책 목록 사진 → 줄) ----------

    @PluginMethod
    public void recognizeText(PluginCall call) {
        String b64 = call.getString("base64");
        boolean shared = Boolean.TRUE.equals(call.getBoolean("shared", false));
        Bitmap bmp = null;
        if (shared) {
            // 공유로 받은 사진: 한 번 읽고 잊는다 (어디에도 저장하지 않음)
            Uri u = MainActivity.takeSharedImage();
            if (u == null) {
                call.reject("사진이 없어요");
                return;
            }
            try (java.io.InputStream in = getContext().getContentResolver().openInputStream(u)) {
                java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
                byte[] chunk = new byte[16384];
                int n;
                while (in != null && (n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
                bmp = decodeScaled(buf.toByteArray(), 2000);
            } catch (Exception | OutOfMemoryError e) {
                bmp = null;
            }
        } else {
            if (b64 == null || b64.isEmpty()) {
                call.reject("사진이 없어요");
                return;
            }
            int comma = b64.indexOf(',');
            if (b64.startsWith("data:") && comma >= 0) b64 = b64.substring(comma + 1);
            try {
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                bmp = decodeScaled(bytes, 2000);
            } catch (Exception | OutOfMemoryError e) {
                bmp = null;
            }
        }
        if (bmp == null) {
            call.reject("사진을 읽지 못했어요");
            return;
        }
        final Bitmap image = bmp;
        final TextRecognizer recognizer;
        try {
            recognizer = TextRecognition.getClient(new KoreanTextRecognizerOptions.Builder().build());
        } catch (Exception e) {
            image.recycle();
            call.reject("글자 인식을 준비하지 못했어요");
            return;
        }
        recognizer
            .process(InputImage.fromBitmap(image, 0))
            .addOnSuccessListener(result -> {
                JSArray lines = new JSArray();
                // 줄마다 위치(사진 안 좌표)도 같이: 표(커리큘럼) 모양을 되살리는 데 쓴다
                JSArray boxes = new JSArray();
                for (Text.TextBlock block : result.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        String t = line.getText();
                        if (t == null || t.trim().isEmpty()) continue;
                        lines.put(t.trim());
                        android.graphics.Rect r = line.getBoundingBox();
                        if (r == null) continue;
                        JSObject b = new JSObject();
                        b.put("t", t.trim());
                        b.put("x", r.left);
                        b.put("y", r.top);
                        b.put("w", r.width());
                        b.put("h", r.height());
                        boxes.put(b);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("lines", lines);
                ret.put("boxes", boxes);
                ret.put("width", image.getWidth());
                ret.put("height", image.getHeight());
                call.resolve(ret);
                closeQuietly(recognizer);
                image.recycle();
            })
            .addOnFailureListener(e -> {
                call.reject("사진에서 글자를 읽지 못했어요");
                closeQuietly(recognizer);
                image.recycle();
            });
    }

    private static void closeQuietly(TextRecognizer r) {
        try {
            r.close();
        } catch (Exception ignored) {}
    }

    /** 긴 변이 max 이하가 되도록 줄여서 연다 */
    private static Bitmap decodeScaled(byte[] bytes, int max) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= max) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap b = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
        if (b == null) return null;
        int w = b.getWidth();
        int h = b.getHeight();
        int longSide = Math.max(w, h);
        if (longSide <= max) return b;
        float scale = (float) max / longSide;
        Bitmap scaled = Bitmap.createScaledBitmap(b, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
        if (scaled != b) b.recycle();
        return scaled;
    }
}
