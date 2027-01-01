// SPDX-License-Identifier: Apache-2.0
import UIKit
import WebKit
import XCTest

@MainActor final class StartupViewTests: XCTestCase {
    // Drive the real view with a held local navigation. No page or server is needed.
    private final class HeldWebView: WKWebView {
        private var held = true
        override var isLoading: Bool { held }

        func finish() {
            willChangeValue(forKey: "loading")
            held = false
            didChangeValue(forKey: "loading")
        }
    }

    private func pixels(_ view: UIView) -> Data {
        view.layoutIfNeeded()
        // Compare the painted colors. Encoded images can differ even with identical pixels.
        let width = Int(view.bounds.width), height = Int(view.bounds.height)
        var data = Data(count: width * height * 4)
        data.withUnsafeMutableBytes { buffer in
            let context = CGContext(data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                    bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            view.layer.render(in: context)
        }
        return data
    }

    func testStatusPaintsOverAnOpaquePageAndYieldsToThePrivacyCover() async throws {
        let web = HeldWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 568), configuration: WKWebViewConfiguration())
        web.scrollView.backgroundColor = .systemBackground
        // The WK scrolling surface may stay opaque even when the outer
        // web view is transparent. Reproduce a white, unpainted page.
        let page = UIView(frame: web.bounds)
        page.backgroundColor = .white
        web.scrollView.addSubview(page)
        let empty = pixels(web)
        let cover = UIView(frame: web.bounds)
        cover.backgroundColor = .black
        cover.isHidden = true
        web.addSubview(cover)
        let status = try XCTUnwrap(NativeStartupView.show(whileLoading: web))
        let index = try XCTUnwrap(web.subviews.firstIndex(of: status))
        XCTAssertGreaterThan(index, try XCTUnwrap(web.subviews.firstIndex(of: web.scrollView)))
        XCTAssertLessThan(index, try XCTUnwrap(web.subviews.firstIndex(of: cover)))
        XCTAssertFalse(status.isUserInteractionEnabled)
        XCTAssertEqual(web.scrollView.backgroundColor, .systemBackground)
        XCTAssertTrue(status.isAccessibilityElement)
        XCTAssertEqual(status.accessibilityLabel, "Opening Lifestream")
        let label = try XCTUnwrap(status.subviews.flatMap(\.subviews).compactMap { $0 as? UILabel }.first)
        let opening = pixels(web)
        XCTAssertNotEqual(opening, empty, "The initial message must be painted above the page.")
        status.showDelay()
        let delayed = pixels(web)
        XCTAssertEqual(label.text, "Still opening Lifestream")
        XCTAssertEqual(label.lineBreakMode, .byWordWrapping)
        XCTAssertNotEqual(delayed, opening, "The longer wait needs visible feedback.")
        XCTAssertNotEqual(delayed, empty)
        cover.isHidden = false
        let protected = pixels(web)
        status.isHidden = true
        XCTAssertEqual(pixels(web), protected, "The privacy cover must hide the entire message.")
        status.isHidden = false
        XCTAssertEqual(status.accessibilityLabel, "Still opening Lifestream")
        XCTAssertTrue(web.isLoading)
        web.finish()
        let removed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "superview == nil"), object: status)
        await fulfillment(of: [removed], timeout: 3)
        XCTAssertNil(status.superview)
        XCTAssertTrue(cover.superview === web)
        cover.isHidden = true
        XCTAssertEqual(pixels(web), empty, "The app must be unobscured after loading.")
        XCTAssertEqual(web.scrollView.backgroundColor, .systemBackground)
        XCTAssertNil(NativeStartupView.show(whileLoading: web))
        status.showDelay()
        XCTAssertNil(status.superview)
    }

    func testLargestMessageFitsAfterRotation() throws {
        let web = HeldWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 568), configuration: WKWebViewConfiguration())
        let status = try XCTUnwrap(NativeStartupView.show(whileLoading: web))
        let label = try XCTUnwrap(status.subviews.flatMap(\.subviews).compactMap { $0 as? UILabel }.first)
        label.font = .preferredFont(forTextStyle: .headline, compatibleWith:
            UITraitCollection(preferredContentSizeCategory: .accessibilityExtraExtraExtraLarge))
        XCTAssertTrue(label.adjustsFontForContentSizeCategory)
        for phase in 0..<2 {
            if phase == 1 { status.showDelay() }
            for size in [CGSize(width: 320, height: 568), CGSize(width: 568, height: 320)] {
                web.frame.size = size
                status.setNeedsLayout()
                web.layoutIfNeeded()
                status.layoutIfNeeded()
                let rect = label.convert(label.bounds, to: web)
                XCTAssertTrue(web.bounds.contains(rect))
                XCTAssertGreaterThan(rect.width, 0)
                XCTAssertGreaterThan(rect.height, 0)
                XCTAssertGreaterThanOrEqual(label.bounds.height, label.sizeThatFits(CGSize(width: label.bounds.width, height: 2000)).height)
            }
        }
        web.finish()
    }

    func testQuickLoadCannotLeaveAWaitingViewOrOverwriteALaterBackground() async throws {
        let web = HeldWebView(frame: .zero, configuration: WKWebViewConfiguration())
        let status = try XCTUnwrap(NativeStartupView.show(whileLoading: web))
        web.scrollView.backgroundColor = .blue
        web.finish()
        let removed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "superview == nil"), object: status)
        await fulfillment(of: [removed], timeout: 3)
        XCTAssertNil(status.superview)
        XCTAssertEqual(web.scrollView.backgroundColor, .blue)
        XCTAssertEqual(status.accessibilityLabel, "Opening Lifestream")
    }
}
