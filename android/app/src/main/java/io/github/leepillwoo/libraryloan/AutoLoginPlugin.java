package io.github.leepillwoo.libraryloan;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * 자동 로그인 (계정별로 사용자가 켰을 때만).
 * - 아이디·비밀번호는 Vault(안드로이드 키스토어 AES-GCM)에 cred:<계정> 으로만 둔다. 비밀번호를 JS 로 다시 꺼내는 메서드는 없다
 *   (아이디만 savedLoginId 로, 비밀번호가 바뀌었을 때 로그인 칸을 채우려고).
 * - 세션이 끊기면 이 플러그인이 안양시 로그인 화면을 앱 안 창으로 열고, 아이디·비밀번호 칸을 채워 로그인 버튼을 누른다.
 * - 안양시 주소(https, *.anyang.go.kr) 밖으로는 이동하지 않는다. 웹 페이지에 JS 브리지를 열지 않는다.
 * - 비밀번호가 틀렸거나(알림창), 화면 구조가 다르거나, 30초 안에 끝나지 않으면 실패로 돌려주고, 앱은 수동 로그인 화면을 연다.
 */
@CapacitorPlugin(name = "AutoLogin")
public class AutoLoginPlugin extends Plugin {

    private static String credKey(String accountId) {
        return LoginSession.credKey(accountId);
    }

    private static boolean validId(String id) {
        return LoginSession.validId(id);
    }

    @PluginMethod
    public void saveCredentials(PluginCall call) {
        String accountId = call.getString("accountId");
        String loginId = call.getString("loginId");
        String password = call.getString("password");
        if (!validId(accountId) || loginId == null || loginId.isEmpty() || password == null || password.isEmpty()) {
            call.reject("아이디와 비밀번호를 넣어 주세요");
            return;
        }
        try {
            JSONObject o = new JSONObject();
            o.put("id", loginId);
            o.put("pw", password);
            Vault.put(getContext(), credKey(accountId), o.toString());
            call.resolve();
        } catch (Exception e) {
            call.reject("저장하지 못했어요");
        }
    }

    @PluginMethod
    public void hasCredentials(PluginCall call) {
        String accountId = call.getString("accountId");
        JSObject ret = new JSObject();
        ret.put("saved", validId(accountId) && Vault.has(getContext(), credKey(accountId)));
        call.resolve(ret);
    }

    /**
     * 저장된 아이디만 돌려준다 (비밀번호가 바뀌었을 때 로그인 칸을 미리 채우려고). 비밀번호는 여전히 꺼낼 수 없다.
     * 못 읽으면 null.
     */
    @PluginMethod
    public void savedLoginId(PluginCall call) {
        String accountId = call.getString("accountId");
        String id = null;
        JSObject ret = new JSObject();
        if (validId(accountId)) {
            Vault.ReadResult credentials = Vault.read(getContext(), credKey(accountId));
            if (credentials.error() != null) ret.put("error", credentials.error());
            String raw = credentials.value();
            if (raw != null) {
                try {
                    id = new JSONObject(raw).optString("id", null);
                } catch (Exception ignored) {}
            }
        }
        ret.put("loginId", id);
        call.resolve(ret);
    }

    @PluginMethod
    public void removeCredentials(PluginCall call) {
        String accountId = call.getString("accountId");
        if (validId(accountId)) Vault.remove(getContext(), credKey(accountId));
        call.resolve();
    }

    @PluginMethod
    public void login(PluginCall call) {
        String accountId = call.getString("accountId");
        String startUrl = call.getString("startUrl", "");
        if (!validId(accountId) || !LoginSession.validStart(startUrl)) {
            call.reject("잘못된 요청");
            return;
        }
        // 실제 로그인 과정은 LoginSession (백그라운드 자동 신청과 같이 씀). 여기서는 앱 안 창으로 보여 준다
        getActivity().runOnUiThread(() -> new LoginSession(getContext(), getActivity(), accountId, startUrl, (ok, reason, message, steps) -> {
            if ("cred_unreadable".equals(reason)) {
                call.reject("저장된 로그인 정보를 읽지 못했어요");
                return;
            }
            if ("invalid".equals(reason)) {
                call.reject("잘못된 요청");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("ok", ok);
            ret.put("reason", reason);
            if (!steps.isEmpty()) ret.put("steps", steps);
            if (message != null) ret.put("message", message);
            call.resolve(ret);
        }).start());
    }
}
