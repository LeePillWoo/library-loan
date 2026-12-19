package io.github.leepillwoo.libraryloan;

import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 글을 안드로이드 공유 창으로 보낸다 (디버그 기록을 카톡 등으로). 파일·사진은 다루지 않는다. */
@CapacitorPlugin(name = "Share")
public class SharePlugin extends Plugin {

    @PluginMethod
    public void text(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.isEmpty()) {
            call.reject("보낼 내용이 없어요");
            return;
        }
        String title = call.getString("title", "보내기");
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        // 너무 긴 글은 공유 창이 거절하므로 앞부분만
        send.putExtra(Intent.EXTRA_TEXT, text.length() > 90000 ? text.substring(0, 90000) : text);
        send.putExtra(Intent.EXTRA_SUBJECT, title);
        try {
            getActivity().startActivity(Intent.createChooser(send, title));
            call.resolve();
        } catch (Exception e) {
            call.reject("공유 창을 열지 못했어요");
        }
    }
}
