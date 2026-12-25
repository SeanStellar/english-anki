import Foundation
import Capacitor
import Security

@objc(SyncCredentialsPlugin)
public class SyncCredentialsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SyncCredentialsPlugin"
    public let jsName = "SyncCredentials"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise)
    ]

    // 仅保存在本机钥匙串（不同步 iCloud），首次解锁后可读取以支持切后台前的安全上传。
    private let service = "com.englishanki.sync-credentials"
    private let lock = NSLock()

    private func baseQuery(account: String) -> [String: Any] {
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let password = call.getString("password"),
              !password.isEmpty,
              password.count <= 16384,
              let identity = call.getString("key"),
              !identity.isEmpty else {
            call.reject("invalid-config")
            return
        }
        guard let data = password.data(using: .utf8) else {
            call.reject("credential-unavailable")
            return
        }

        lock.lock()
        defer { lock.unlock() }

        var updateQuery = baseQuery(account: identity)
        let attributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]

        let status = SecItemUpdate(updateQuery as CFDictionary, attributes as CFDictionary)
        if status == errSecSuccess {
            call.resolve()
            return
        }
        if status != errSecItemNotFound {
            call.reject("credential-unavailable")
            return
        }

        updateQuery[kSecValueData as String] = data
        updateQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let addStatus = SecItemAdd(updateQuery as CFDictionary, nil)
        if addStatus == errSecSuccess {
            call.resolve()
        } else {
            // 不向 JS 或日志暴露密钥、密码或底层错误详情。
            call.reject("credential-unavailable")
        }
    }

    @objc func get(_ call: CAPPluginCall) {
        guard let identity = call.getString("key"), !identity.isEmpty else {
            call.reject("invalid-config")
            return
        }

        lock.lock()
        defer { lock.unlock() }

        var query = baseQuery(account: identity)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound {
            call.resolve(["password": ""])
            return
        }
        guard status == errSecSuccess,
              let data = item as? Data,
              let password = String(data: data, encoding: .utf8) else {
            call.reject("credential-unavailable")
            return
        }
        call.resolve(["password": password])
    }
}
