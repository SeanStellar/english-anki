package com.englishanki.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "SyncCredentials")
public class SyncCredentialsPlugin extends Plugin {
    private static final String ALIAS = "english-anki-webdav-v1";
    private static final String PREFS = "english_anki_sync_secrets";

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        if (!create) throw new IllegalStateException();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build());
        return generator.generateKey();
    }

    @PluginMethod
    public synchronized void set(PluginCall call) {
        String password = call.getString("password");
        String identity = call.getString("key");
        if (password == null || password.isEmpty() || password.length() > 4096 || identity == null || identity.isEmpty()) {
            call.reject("invalid-config");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            cipher.updateAAD(identity.getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = cipher.doFinal(password.getBytes(StandardCharsets.UTF_8));
            boolean saved = preferences().edit()
                .putString("identity", identity)
                .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .putString("ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .commit();
            if (!saved) throw new IllegalStateException();
            call.resolve();
        } catch (Exception ignored) {
            // 不向 JS 或日志暴露密钥、密码或底层异常内容。
            call.reject("credential-unavailable");
        }
    }

    @PluginMethod
    public synchronized void get(PluginCall call) {
        String identity = call.getString("key");
        try {
            SharedPreferences prefs = preferences();
            JSObject result = new JSObject();
            if (identity == null || !identity.equals(prefs.getString("identity", ""))) {
                result.put("password", "");
                call.resolve(result);
                return;
            }
            String encrypted = prefs.getString("ciphertext", null);
            String iv = prefs.getString("iv", null);
            if (encrypted == null || iv == null) throw new IllegalStateException();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            cipher.updateAAD(identity.getBytes(StandardCharsets.UTF_8));
            result.put("password", new String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), StandardCharsets.UTF_8));
            call.resolve(result);
        } catch (Exception ignored) {
            call.reject("credential-unavailable");
        }
    }
}
