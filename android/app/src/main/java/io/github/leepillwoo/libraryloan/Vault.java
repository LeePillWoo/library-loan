package io.github.leepillwoo.libraryloan;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * 이 폰에만 두는 암호화 보관함. 안드로이드 키스토어의 AES-256-GCM 키(기기 밖으로 못 나감)로 암호화해 앱 전용 저장소에 둔다.
 * 계정별 세션 쿠키(cookies:*)와, 사용자가 켠 경우에만 자동 로그인 정보(cred:*)를 담는다.
 * allowBackup=false 라 백업으로도 나가지 않는다.
 */
final class Vault {
    private static final String KEY_ALIAS = "library-loan-session-vault";
    private static final String PREFS = "session_vault";

    private Vault() {}

    private static SecretKey key() throws Exception {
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

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void put(Context ctx, String name, String value) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        byte[] enc = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
        String packed = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(enc, Base64.NO_WRAP);
        prefs(ctx).edit().putString(name, packed).apply();
    }

    /** 없거나 풀 수 없으면 null (풀 수 없는 값은 지움) */
    static String get(Context ctx, String name) {
        String packed = prefs(ctx).getString(name, null);
        if (packed == null) return null;
        try {
            String[] parts = packed.split(":", 2);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(c.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            remove(ctx, name);
            return null;
        }
    }

    static boolean has(Context ctx, String name) {
        return prefs(ctx).contains(name);
    }

    static void remove(Context ctx, String name) {
        prefs(ctx).edit().remove(name).apply();
    }
}
