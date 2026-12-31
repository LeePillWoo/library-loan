package io.github.leepillwoo.libraryloan;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * 이 폰에만 두는 암호화 보관함. 안드로이드 키스토어의 AES-256-GCM 키(기기 밖으로 못 나감)로 암호화해 앱 전용 저장소에 둔다.
 * 계정별 세션 쿠키(cookies:*)와, 사용자가 켠 경우에만 자동 로그인 정보(cred:*)를 담는다.
 * allowBackup=false 라 백업으로도 나가지 않는다.
 * 업데이트해도 키(별칭)·prefs 이름이 같으면 그대로 읽힌다. 둘 다 바꾸지 말 것 (바꾸면 모든 사용자가 다시 로그인해야 함).
 */
final class Vault {
    private static final String KEY_ALIAS = "library-loan-session-vault";
    private static final String PREFS = "session_vault";

    private Vault() {}

    // 두 스레드(앱 화면·백그라운드)가 동시에 처음 키를 만들면 한쪽 키로 쓴 값이 못 읽히게 된다 → 한 번에 하나만
    // 읽을 때는 키를 만들지 않는다(null): 키스토어가 잠깐 '없음'이라고 할 때 새로 만들면 저장해 둔 것이 모두 못 읽게 된다
    private static synchronized SecretKey key(boolean create) throws Exception {
        for (int i = 0; ; i++) {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
            if (i == 2) break;
            Thread.sleep(100);
        }
        if (!create) return null;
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
        c.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] enc = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
        String packed = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(enc, Base64.NO_WRAP);
        prefs(ctx).edit().putString(name, packed).apply();
    }

    static String get(Context ctx, String name) {
        return read(ctx, name).value();
    }

    record ReadResult(String value, String error) {}

    // 자격증명은 직접 덮어쓰거나 명시적으로 지울 때까지 보존한다.
    static ReadResult invalid(String name, String reason, Runnable discard) {
        if (name.startsWith("cred:")) return new ReadResult(null, reason);
        discard.run();
        return new ReadResult(null, null);
    }

    static ReadResult read(Context ctx, String name) {
        String packed = prefs(ctx).getString(name, null);
        if (packed == null) return new ReadResult(null, null);
        String[] parts = packed.split(":", 2);
        byte[] iv;
        byte[] enc;
        try {
            if (parts.length != 2) throw new IllegalArgumentException("shape");
            iv = Base64.decode(parts[0], Base64.NO_WRAP);
            enc = Base64.decode(parts[1], Base64.NO_WRAP);
        } catch (IllegalArgumentException e) {
            return invalid(name, "vault_format", () -> remove(ctx, name));
        }
        try {
            SecretKey key = key(false);
            if (key == null) return new ReadResult(null, name.startsWith("cred:") ? "vault_auth_tag" : null);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            return new ReadResult(new String(c.doFinal(enc), StandardCharsets.UTF_8), null);
        } catch (AEADBadTagException e) {
            return invalid(name, "vault_auth_tag", () -> remove(ctx, name));
        } catch (Exception e) {
            // 일시 오류: 값은 그대로 두고 이번만 못 읽음
            return new ReadResult(null, null);
        }
    }

    static boolean has(Context ctx, String name) {
        return prefs(ctx).contains(name);
    }

    static void remove(Context ctx, String name) {
        prefs(ctx).edit().remove(name).apply();
    }
}
