package io.github.leepillwoo.libraryloan;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 앱 업데이트: 이 저장소 GitHub 릴리스의 새 APK 를 앱 캐시에 받아 안드로이드 설치 화면을 연다. 웹 쪽: web/src/update.ts
 * 안드로이드는 앱이 몰래 설치할 수 없어서 마지막 "설치"는 사용자가 누른다. 같은 서명 키라 기록은 그대로 남는다.
 * (학원노트 앱의 AppUpdatePlugin 과 같은 방식)
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    /** 이 저장소의 릴리스만 받는다 (web/src/update.ts 의 RELEASE_DOWNLOAD_PREFIX 와 같음) */
    private static final String ALLOWED_PREFIX = "https://github.com/LeePillWoo/library-loan/releases/download/";

    /** 지금 설치된 앱 버전 (versionName / versionCode) */
    @PluginMethod
    public void getVersion(PluginCall call) {
        try {
            Context c = getContext();
            android.content.pm.PackageInfo info = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            JSObject ret = new JSObject();
            ret.put("version", info.versionName);
            ret.put("build", Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("버전을 읽지 못했어요");
        }
    }

    /** 설치 권한(출처를 알 수 없는 앱)이 있는지 */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("allowed", Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !url.startsWith(ALLOWED_PREFIX) || !url.endsWith("/library-loan.apk")) {
            call.reject("업데이트 주소가 올바르지 않아요.");
            return;
        }
        Context context = getContext();
        // 안드로이드 8부터 "출처를 알 수 없는 앱 설치"를 앱마다 허용해야 한다. 없으면 설정 화면을 연다.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(settings);
            call.reject("설치 권한을 허용한 뒤 다시 눌러 주세요.", "NEED_PERMISSION");
            return;
        }

        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                File dir = new File(context.getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("저장 폴더를 만들지 못했어요");
                File file = new File(dir, "library-loan.apk");
                // GitHub 는 다른 https 주소(objects.githubusercontent.com)로 넘겨준다. https 가 아닌 곳으로는 따라가지 않는다.
                URL current = new URL(url);
                int hops = 0;
                while (true) {
                    connection = (HttpURLConnection) current.openConnection();
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(15000);
                    connection.setReadTimeout(30000);
                    int code = connection.getResponseCode();
                    if (code >= 300 && code < 400) {
                        String loc = connection.getHeaderField("Location");
                        connection.disconnect();
                        if (loc == null || ++hops > 5) throw new Exception("다운로드 주소를 따라가지 못했어요");
                        current = new URL(current, loc);
                        if (!"https".equals(current.getProtocol())) throw new Exception("https 가 아닌 주소는 받지 않아요");
                        continue;
                    }
                    if (code != HttpURLConnection.HTTP_OK) throw new Exception("HTTP " + code);
                    break;
                }
                long total = connection.getContentLengthLong();
                try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(file)) {
                    byte[] buffer = new byte[64 * 1024];
                    long done = 0;
                    int lastPercent = -1;
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        done += read;
                        if (total > 0) {
                            int percent = (int) (done * 100 / total);
                            if (percent != lastPercent) {
                                lastPercent = percent;
                                JSObject progress = new JSObject();
                                progress.put("percent", percent);
                                notifyListeners("progress", progress);
                            }
                        }
                    }
                }
                Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(uri, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(install);
                call.resolve();
            } catch (Exception e) {
                call.reject("업데이트를 내려받지 못했어요: " + e.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        }).start();
    }
}
