import XCTest
@testable import AssistantCore

final class AcknowledgmentClockCalibrationTests: XCTestCase {
    func testManifestRoundTripBoundsAndOrigin() throws {
        let calibration = try XCTUnwrap(AcknowledgmentClockCalibration(
            timing:["clock":"server-performance-now/1","timeOriginMs":1_800_000_000_000.0,"monotonicMs":500.0],
            sentMs:1000,receivedMs:1100))
        XCTAssertEqual(calibration.roundTripMs,100)
        XCTAssertEqual(calibration.offsetLowerMs,500)
        XCTAssertEqual(calibration.offsetUpperMs,600)
        XCTAssertEqual(calibration.metadata["timeOriginMs"] as? Double,1_800_000_000_000)
        XCTAssertEqual(calibration.metadata["localClock"] as? String,"ProcessInfo.systemUptime*1000")
        let earlier = try XCTUnwrap(AcknowledgmentClockCalibration(
            timing:["clock":"server-performance-now/1","timeOriginMs":2.0,"monotonicMs":5000.0],
            sentMs:1000,receivedMs:1100))
        XCTAssertEqual(earlier.offsetLowerMs,-4000)
        XCTAssertEqual(earlier.offsetUpperMs,-3900)
    }
    func testOldInvalidAndNonMonotonicManifestIsUncalibrated() {
        let valid:[String:Any] = ["clock":"server-performance-now/1","timeOriginMs":100.0,"monotonicMs":500.0]
        XCTAssertNil(AcknowledgmentClockCalibration(timing:nil,sentMs:1000,receivedMs:1100))
        XCTAssertNil(AcknowledgmentClockCalibration(timing:valid,sentMs:1100,receivedMs:1000))
        XCTAssertNil(AcknowledgmentClockCalibration(timing:valid,sentMs:.infinity,receivedMs:.infinity))
        let invalids:[[String:Any]] = [
            ["clock":"unknown","timeOriginMs":100.0,"monotonicMs":500.0],
            ["clock":"server-performance-now/1","timeOriginMs":true,"monotonicMs":500.0],
            ["clock":"server-performance-now/1","timeOriginMs":100.0,"monotonicMs":-1.0],
            ["clock":"server-performance-now/1","timeOriginMs":100.0,"monotonicMs":Double.nan]
        ]
        for invalid in invalids {
            XCTAssertNil(AcknowledgmentClockCalibration(timing:invalid,sentMs:1000,receivedMs:1100))
        }
    }
}
