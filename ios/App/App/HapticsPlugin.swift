import UIKit
import Capacitor

/// 零依赖原生 iOS Taptic Engine 触觉反馈插件，供底栏滑动、翻卡、评分、抽屉下拉与冲突提醒使用。
@objc(HapticsPlugin)
public class HapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HapticsPlugin"
    public let jsName = "AnkiHaptics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "selection", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "impact", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notification", returnType: CAPPluginReturnPromise)
    ]

    @objc func selection(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let generator = UISelectionFeedbackGenerator()
            generator.prepare()
            generator.selectionChanged()
            call.resolve()
        }
    }

    @objc func impact(_ call: CAPPluginCall) {
        let styleName = (call.getString("style") ?? "light").lowercased()
        DispatchQueue.main.async {
            let style: UIImpactFeedbackGenerator.FeedbackStyle
            switch styleName {
            case "heavy":
                style = .heavy
            case "medium":
                style = .medium
            case "rigid":
                style = .rigid
            case "soft":
                style = .soft
            default:
                style = .light
            }
            let generator = UIImpactFeedbackGenerator(style: style)
            generator.prepare()
            generator.impactOccurred()
            call.resolve()
        }
    }

    @objc func notification(_ call: CAPPluginCall) {
        let typeName = (call.getString("type") ?? "success").lowercased()
        DispatchQueue.main.async {
            let type: UINotificationFeedbackGenerator.FeedbackType
            switch typeName {
            case "warning":
                type = .warning
            case "error":
                type = .error
            default:
                type = .success
            }
            let generator = UINotificationFeedbackGenerator()
            generator.prepare()
            generator.notificationOccurred(type)
            call.resolve()
        }
    }
}
