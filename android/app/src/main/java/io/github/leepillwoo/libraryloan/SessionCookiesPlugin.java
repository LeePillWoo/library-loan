package io.github.leepillwoo.libraryloan;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.CookieManager;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/**
 * 도서관 로그인 세션 쿠키를 계정별로 저장·교체하기 위한 아주 작은 플러그인.
 * CapacitorCookies.getCookies 는 document.cookie 를 읽어서 HttpOnly 세션 쿠키(JSESSIONID)를 못 본다.
 * 비밀번호는 다루지 않는다. 쿠키 문자열만 읽고 쓴다.
 * 계정별로 보관하는 쿠키는 vault* 로 안드로이드 키스토어(AES-GCM, 키는 기기 밖으로 못 나감)로 암호화해 앱 전용 저장소에 둔다.
 */
@CapacitorPlugin(name = "SessionCookies")
public class SessionCookiesPlugin extends Plugin {

    /** url 에 보내질 쿠키 전체 ("a=1; b=2"), HttpOnly 포함 */
    @PluginMethod
    public void get(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("url 필요");
            return;
        }
        String cookie = CookieManager.getInstance().getCookie(url);
        JSObject ret = new JSObject();
        ret.put("cookie", cookie == null ? "" : cookie);
        call.resolve(ret);
    }

    /** url 에 "name=value" 쿠키들을 심는다 (세션 쿠키로) */
    @PluginMethod
    public void set(PluginCall call) {
        String url = call.getString("url");
        JSArray list = call.getArray("cookies");
        if (url == null || list == null) {
            call.reject("url, cookies 필요");
            return;
        }
        CookieManager cm = CookieManager.getInstance();
        try {
            for (int i = 0; i < list.length(); i++) {
                cm.setCookie(url, list.getString(i) + "; Path=/; Secure");
            }
        } catch (JSONException e) {
            call.reject("cookies 형식 오류");
            return;
        }
        cm.flush();
        call.resolve();
    }

    /** 앱의 모든 쿠키를 지운다 (계정 바꾸기·새 계정 로그인 전에) */
    @PluginMethod
    public void clear(PluginCall call) {
        CookieManager cm = CookieManager.getInstance();
        cm.removeAllCookies(ok -> {
            cm.flush();
            call.resolve();
        });
    }

    // ---------- 암호화 보관함 (계정별 세션 쿠키) ----------
    private static final String KEY_ALIAS = "library-loan-session-vault";
    private static final String PREFS = "session_vault";

    private SecretKey vaultKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(
            new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return gen.generateKey();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void vaultSet(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (key == null || value == null) {
            call.reject("key, value 필요");
            return;
        }
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, vaultKey());
            byte[] enc = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String packed = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(enc, Base64.NO_WRAP);
            prefs().edit().putString(key, packed).apply();
            call.resolve();
        } catch (Exception e) {
            call.reject("보관하지 못했어요");
        }
    }

    @PluginMethod
    public void vaultGet(PluginCall call) {
        String key = call.getString("key");
        JSObject ret = new JSObject();
        String packed = key == null ? null : prefs().getString(key, null);
        if (packed == null) {
            ret.put("value", null);
            call.resolve(ret);
            return;
        }
        try {
            String[] parts = packed.split(":", 2);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, vaultKey(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            ret.put("value", new String(c.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
        } catch (Exception e) {
            // 키가 바뀌었거나 깨졌으면 없는 것으로 (다시 로그인)
            prefs().edit().remove(key).apply();
            ret.put("value", null);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void vaultRemove(PluginCall call) {
        String key = call.getString("key");
        if (key != null) prefs().edit().remove(key).apply();
        call.resolve();
    }
}
