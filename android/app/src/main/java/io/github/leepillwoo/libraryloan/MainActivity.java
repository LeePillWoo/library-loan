package io.github.leepillwoo.libraryloan;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** 앱 화면이 떠 있는지 (떠 있으면 백그라운드 실행은 건너뛰고 앱이 직접 권한다) */
    private static volatile boolean visible = false;

    // 앱을 연 이유: libraryloan://book/… 링크, 알림을 눌러 연 경우의 대상. BackgroundPlugin.takeLaunch 가 한 번 읽고 지운다
    private static String launchLink;
    private static String launchNotice;

    static boolean isVisible() {
        return visible;
    }

    /** [link, notice] 를 돌려주고 지운다 */
    static synchronized String[] takeLaunch() {
        String[] out = { launchLink, launchNotice };
        launchLink = null;
        launchNotice = null;
        return out;
    }

    private static synchronized void capture(Intent intent) {
        if (intent == null) return;
        String notice = intent.getStringExtra(AutoHost.EXTRA_NOTICE);
        if (notice != null) launchNotice = notice;
        Uri data = intent.getData();
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && data != null && "libraryloan".equals(data.getScheme())) {
            launchLink = data.toString();
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SessionCookiesPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(AutoLoginPlugin.class);
        registerPlugin(SharePlugin.class);
        registerPlugin(BackgroundPlugin.class);
        super.onCreate(savedInstanceState);
        capture(getIntent());
        EdgeToEdge.enable(this);
        // 폰의 글자 크기 설정을 따른다 (WebView 는 기본으로 100% 고정)
        float scale = getResources().getConfiguration().fontScale;
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setTextZoom(Math.round(Math.min(2f, Math.max(0.85f, scale)) * 100));
        }
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        capture(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        visible = true;
    }

    @Override
    public void onPause() {
        visible = false;
        super.onPause();
    }
}
