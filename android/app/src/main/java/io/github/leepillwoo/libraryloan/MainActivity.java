package io.github.leepillwoo.libraryloan;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** 앱 화면이 떠 있는지 (떠 있으면 백그라운드 실행은 건너뛰고 앱이 직접 권한다) */
    private static volatile boolean visible = false;

    // 앱을 연 이유: libraryloan://book/… 링크, 회원증 바로가기(libraryloan://card), 알림을 눌러 연 경우의 대상. BackgroundPlugin.takeLaunch 가 한 번 읽고 지운다
    private static String launchLink;
    private static String launchNotice;
    // 공유로 받은 사진(커리큘럼)·글(책 목록). 사진은 주소만 들고 있다가 글자 인식 때 한 번 읽는다
    private static Uri sharedImage;
    private static String sharedText;

    static boolean isVisible() {
        return visible;
    }

    /** [link, notice, sharedText, hasImage] 를 돌려주고 지운다 (사진 주소는 takeSharedImage 로) */
    static synchronized String[] takeLaunch() {
        String[] out = { launchLink, launchNotice, sharedText, sharedImage != null ? "1" : null };
        launchLink = null;
        launchNotice = null;
        sharedText = null;
        return out;
    }

    static synchronized Uri takeSharedImage() {
        Uri u = sharedImage;
        sharedImage = null;
        return u;
    }

    private static synchronized void capture(Intent intent) {
        if (intent == null) return;
        String notice = intent.getStringExtra(AutoHost.EXTRA_NOTICE);
        if (notice != null) launchNotice = notice;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String type = intent.getType();
            if (type != null && type.startsWith("image/")) {
                Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) sharedImage = u;
            } else if (type != null && type.startsWith("text/")) {
                String t = intent.getStringExtra(Intent.EXTRA_TEXT);
                if (t != null && !t.trim().isEmpty()) sharedText = t.length() > 20000 ? t.substring(0, 20000) : t;
            }
        }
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
        registerPlugin(CardScreenPlugin.class);
        registerPlugin(HapticPlugin.class);
        registerPlugin(PrintPlugin.class);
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
