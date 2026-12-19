package io.github.leepillwoo.libraryloan;

import android.view.HapticFeedbackConstants;
import android.view.View;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 길게 눌러 끌어 옮길 때 '톡' (web/src/drag-sort.ts). 화면 진동 피드백이라 권한이 필요 없고, 폰 설정에서 끄면 울리지 않는다 */
@CapacitorPlugin(name = "Haptic")
public class HapticPlugin extends Plugin {

    @PluginMethod
    public void tick(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            View v = getBridge().getWebView();
            if (v != null) v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            call.resolve();
        });
    }
}
