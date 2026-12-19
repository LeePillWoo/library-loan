package io.github.leepillwoo.libraryloan;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 인쇄 플러그인 (학원노트 PrintPlugin 과 같은 방식). 웹뷰에서는 window.print() 가 동작하지 않아서
 * 안드로이드 인쇄 서비스(미리보기·네트워크 프린터·PDF로 저장)를 직접 연다. 웹 쪽: web/src/print-books.ts
 * 인쇄 모양은 웹의 @media print CSS(web/public/print-books.css)를 그대로 따른다.
 */
@CapacitorPlugin(name = "Print")
public class PrintPlugin extends Plugin {

    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "콩이의 도서관");
        boolean landscape = Boolean.TRUE.equals(call.getBoolean("landscape", false));
        PrintAttributes.MediaSize mediaSize = landscape
                ? PrintAttributes.MediaSize.ISO_A4.asLandscape()
                : PrintAttributes.MediaSize.ISO_A4.asPortrait();
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager manager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter adapter = getBridge().getWebView().createPrintDocumentAdapter(name);
                PrintAttributes attributes = new PrintAttributes.Builder()
                        .setMediaSize(mediaSize)
                        .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                        .build();
                manager.print(name, adapter, attributes);
                call.resolve();
            } catch (Exception e) {
                call.reject("인쇄 창을 열지 못했어요: " + e.getMessage());
            }
        });
    }
}
