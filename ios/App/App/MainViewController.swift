import UIKit
import WebKit
import Capacitor

/// 代理 UIScrollViewDelegate：彻底阻断 iOS WKWebView 的双击放大与双指缩放，
/// 同时把其余滚动代理回调原样转发给 Capacitor 的 WebViewDelegationHandler。
private final class LockedZoomScrollViewDelegate: NSObject, UIScrollViewDelegate {
    weak var forwardingDelegate: UIScrollViewDelegate?

    func viewForZooming(in scrollView: UIScrollView) -> UIView? {
        return nil
    }

    func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
        scrollView.pinchGestureRecognizer?.isEnabled = false
        if scrollView.zoomScale != 1.0 {
            scrollView.setZoomScale(1.0, animated: false)
        }
        forwardingDelegate?.scrollViewWillBeginZooming?(scrollView, with: view)
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        if scrollView.zoomScale != 1.0 {
            scrollView.setZoomScale(1.0, animated: false)
        }
        forwardingDelegate?.scrollViewDidZoom?(scrollView)
    }

    override func responds(to aSelector: Selector!) -> Bool {
        return super.responds(to: aSelector) || (forwardingDelegate?.responds(to: aSelector) ?? false)
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        if let delegate = forwardingDelegate, delegate.responds(to: aSelector) {
            return delegate
        }
        return super.forwardingTarget(for: aSelector)
    }
}

class MainViewController: CAPBridgeViewController {
    private let scrollDelegateProxy = LockedZoomScrollViewDelegate()

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(SyncCredentialsPlugin())
        bridge?.registerPluginInstance(HapticsPlugin())
        configureWebViewForIOS()
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        configureWebViewForIOS()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        disableZoomGestures()
        resetZoomIfNeeded()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        resetZoomIfNeeded()
    }

    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let config = super.webViewConfiguration(for: instanceConfiguration)
        config.defaultWebpagePreferences.preferredContentMode = .mobile
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        // 在文档最早阶段加固 viewport，防止自签名包或系统无障碍字体异常放大。
        let lockViewportScript = """
        (function() {
          try {
            var meta = document.querySelector('meta[name="viewport"]');
            var content = 'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';
            if (meta) {
              meta.setAttribute('content', content);
            } else if (document.head) {
              meta = document.createElement('meta');
              meta.name = 'viewport';
              meta.content = content;
              document.head.appendChild(meta);
            }
          } catch (e) {}
        })();
        """
        config.userContentController.addUserScript(
            WKUserScript(source: lockViewportScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        )
        return config
    }

    private func configureWebViewForIOS() {
        guard let wv = webView else { return }
        wv.allowsBackForwardNavigationGestures = false
        wv.allowsLinkPreview = false
        wv.isOpaque = false
        wv.backgroundColor = UIColor(red: 244/255, green: 244/255, blue: 238/255, alpha: 1.0)

        let sv = wv.scrollView
        sv.contentInsetAdjustmentBehavior = .never
        sv.bounces = false
        sv.bouncesZoom = false
        sv.alwaysBounceVertical = false
        sv.alwaysBounceHorizontal = false
        sv.showsVerticalScrollIndicator = false
        sv.showsHorizontalScrollIndicator = false
        sv.isScrollEnabled = false
        sv.minimumZoomScale = 1.0
        sv.maximumZoomScale = 1.0
        sv.zoomScale = 1.0
        sv.pinchGestureRecognizer?.isEnabled = false
        if sv.delegate !== scrollDelegateProxy {
            scrollDelegateProxy.forwardingDelegate = sv.delegate
            sv.delegate = scrollDelegateProxy
        }
        disableZoomGestures()
    }

    private func resetZoomIfNeeded() {
        guard let sv = webView?.scrollView else { return }
        sv.minimumZoomScale = 1.0
        sv.maximumZoomScale = 1.0
        if sv.zoomScale != 1.0 {
            sv.setZoomScale(1.0, animated: false)
        }
        if sv.contentOffset != .zero {
            sv.setContentOffset(.zero, animated: false)
        }
    }

    private func disableZoomGestures() {
        guard let sv = webView?.scrollView else { return }
        sv.pinchGestureRecognizer?.isEnabled = false
        disableZoomGestures(in: sv)
    }

    private func disableZoomGestures(in view: UIView) {
        if let recognizers = view.gestureRecognizers {
            for recognizer in recognizers {
                if recognizer is UIPinchGestureRecognizer {
                    recognizer.isEnabled = false
                } else if let tap = recognizer as? UITapGestureRecognizer,
                          tap.numberOfTapsRequired == 2,
                          tap.numberOfTouchesRequired == 1 {
                    // 禁用 WKWebView/WKContentView 原生单指双击放大手势，避免连点卡片或按钮导致页面放爆。
                    tap.isEnabled = false
                }
            }
        }
        for subview in view.subviews {
            let className = NSStringFromClass(type(of: subview))
            if subview === webView?.scrollView || className.contains("WK") || className.contains("Scroll") {
                disableZoomGestures(in: subview)
            }
        }
    }
}
