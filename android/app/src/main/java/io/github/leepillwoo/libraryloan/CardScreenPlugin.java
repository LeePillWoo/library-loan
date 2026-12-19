package io.github.leepillwoo.libraryloan;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.view.Window;
import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 회원증 팝업이 떠 있는 동안만: 이 앱 화면 밝기 최대 + 꺼지지 않게, '가로로 보기'를 누르면 가로 고정.
 * 폰 전체 밝기 설정은 건드리지 않는다(이 창에만 적용, 닫으면 원래대로). 권한 필요 없음.
 */
@CapacitorPlugin(name = "CardScreen")
public class CardScreenPlugin extends Plugin {

    private Integer savedOrientation = null;

    @PluginMethod
    public void bright(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Activity a = getActivity();
        a.runOnUiThread(() -> {
            Window w = a.getWindow();
            WindowManager.LayoutParams lp = w.getAttributes();
            lp.screenBrightness = on ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
            w.setAttributes(lp);
            if (on) w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @PluginMethod
    public void landscape(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Activity a = getActivity();
        a.runOnUiThread(() -> {
            if (on) {
                if (savedOrientation == null) savedOrientation = a.getRequestedOrientation();
                a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            } else {
                a.setRequestedOrientation(savedOrientation != null ? savedOrientation : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                savedOrientation = null;
            }
            call.resolve();
        });
    }
}
