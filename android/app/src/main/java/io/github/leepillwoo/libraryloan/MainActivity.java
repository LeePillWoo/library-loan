package io.github.leepillwoo.libraryloan;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SessionCookiesPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(AutoLoginPlugin.class);
        registerPlugin(SharePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // 폰의 글자 크기 설정을 따른다 (WebView 는 기본으로 100% 고정)
        float scale = getResources().getConfiguration().fontScale;
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setTextZoom(Math.round(Math.min(2f, Math.max(0.85f, scale)) * 100));
        }
    }
}
