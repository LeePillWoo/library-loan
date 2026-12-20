package io.github.leepillwoo.libraryloan;

import static org.junit.Assert.*;

import java.util.HashMap;
import java.util.Map;
import org.junit.Test;

public class VaultTest {
    @Test
    public void unreadableCredentialsAreKeptAndOnlyErrorCodeIsReturned() {
        for (String reason : new String[]{"vault_format", "vault_auth_tag"}) {
            Map<String, String> saved = new HashMap<>();
            String key = LoginSession.credKey("fixture");
            saved.put(key, "fixture-data");
            Vault.ReadResult result = Vault.invalid(key, reason, () -> saved.remove(key));
            assertEquals("fixture-data", saved.get(key));
            assertNull(result.value());
            assertEquals(reason, result.error());
        }
    }

    @Test
    public void brokenCookiesStillUseExistingCleanup() {
        Map<String, String> saved = new HashMap<>();
        String key = "cookies:fixture";
        saved.put(key, "fixture-data");
        assertNull(Vault.invalid(key, "vault_format", () -> saved.remove(key)).error());
        assertFalse(saved.containsKey(key));
    }
}
