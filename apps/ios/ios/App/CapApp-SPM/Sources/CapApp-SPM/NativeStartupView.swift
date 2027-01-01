// SPDX-License-Identifier: Apache-2.0
import UIKit
import WebKit

/// WebKit can hold the first local navigation before any HTML is visible.
/// Show progress while leaving the system checks and input routing alone.
@MainActor final class NativeStartupView: UIView {
    private weak var webView: WKWebView?
    private var observation: NSKeyValueObservation?
    private var delay: Task<Void, Never>?
    private let panel = UIView()
    private let spinner = UIActivityIndicatorView(style: .medium)
    private let message = UILabel()

    @discardableResult
    static func show(whileLoading webView: WKWebView) -> NativeStartupView? {
        guard webView.isLoading, webView.scrollView.superview === webView else { return nil }
        let status = NativeStartupView(frame: webView.bounds)
        status.webView = webView
        // WebKit's scrolling surface can stay opaque even when the outer view is clear.
        // Leave higher layers (including system UI and the privacy cover) in front.
        webView.insertSubview(status, aboveSubview: webView.scrollView)
        status.prepare()
        status.observation = webView.observe(\.isLoading, options: [.initial, .new]) { [weak status] _, change in
            guard change.newValue == false else { return }
            Task { @MainActor in status?.removeStatus() }
        }
        status.delay = Task { [weak status] in
            do { try await Task.sleep(nanoseconds: 8_000_000_000) } catch { return }
            status?.showDelay()
        }
        return status
    }

    private func prepare() {
        autoresizingMask = [.flexibleWidth, .flexibleHeight]
        isUserInteractionEnabled = false
        accessibilityIdentifier = "startup-progress"
        isAccessibilityElement = true
        accessibilityTraits = .staticText
        accessibilityLabel = "Opening Lifestream"
        panel.backgroundColor = .secondarySystemBackground
        panel.layer.cornerRadius = 18
        panel.layer.cornerCurve = .continuous
        addSubview(panel)
        spinner.color = .systemTeal
        panel.addSubview(spinner)
        if !UIAccessibility.isReduceMotionEnabled { spinner.startAnimating() }
        message.text = accessibilityLabel
        message.textColor = .label
        message.font = .preferredFont(forTextStyle: .headline)
        message.adjustsFontForContentSizeCategory = true
        message.textAlignment = .center
        message.lineBreakMode = .byWordWrapping
        message.numberOfLines = 0
        panel.addSubview(message)
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let area = bounds.inset(by: safeAreaInsets)
        guard area.width > 64, area.height > 0 else { return }
        let width = min(area.width - 32, message.font.pointSize > 22 ? 520 : 314)
        let textWidth = width - 32
        let textHeight = ceil(message.sizeThatFits(CGSize(width: textWidth, height: .greatestFiniteMagnitude)).height)
        let inset: CGFloat = spinner.isAnimating ? 52 : 20
        let height = textHeight + inset + 20
        panel.frame = CGRect(x: floor(area.midX - width / 2), y: floor(area.midY - height / 2), width: width, height: height)
        spinner.center = CGPoint(x: width / 2, y: 30)
        message.frame = CGRect(x: 16, y: inset, width: textWidth, height: textHeight)
    }

    func showDelay() {
        guard webView?.isLoading == true, superview != nil else { return }
        message.text = "Still opening Lifestream"
        accessibilityLabel = message.text
        setNeedsLayout()
    }

    private func removeStatus() {
        observation?.invalidate()
        observation = nil
        delay?.cancel()
        delay = nil
        removeFromSuperview()
    }
}
