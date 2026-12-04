import XCTest

final class PublisherEmitDecisionTests: XCTestCase {
    private func reason(
        forced: String? = nil,
        previous: Bool = true,
        elapsed: TimeInterval = 10,
        distance: Double = 0,
        bearing: Double = 0
    ) -> String? {
        PublisherEmitDecision.reason(
            forced: forced,
            hasPreviousEmission: previous,
            elapsed: elapsed,
            distanceMeters: distance,
            bearingDelta: bearing
        )
    }

    func testForcedReasonWins() {
        XCTAssertEqual(reason(forced: "recovery", elapsed: 0), "recovery")
        XCTAssertEqual(reason(forced: "heartbeat", previous: false), "heartbeat")
    }

    func testFirstFix() {
        XCTAssertEqual(reason(previous: false, elapsed: .infinity, distance: .infinity), "force")
    }

    func testHeartbeatAtSixtySeconds() {
        XCTAssertEqual(reason(elapsed: 60), "heartbeat")
        XCTAssertNil(reason(elapsed: 59.9))
    }

    func testTurnNeedsThreeSecondsThreeMetersAndEighteenDegrees() {
        XCTAssertEqual(reason(elapsed: 3, distance: 3, bearing: 18), "turn")
        XCTAssertNil(reason(elapsed: 2.9, distance: 3, bearing: 18))
        XCTAssertNil(reason(elapsed: 3, distance: 2.9, bearing: 18))
        XCTAssertNil(reason(elapsed: 3, distance: 3, bearing: 17.9))
        XCTAssertEqual(reason(elapsed: 3, distance: 10, bearing: 18), "turn")
    }

    func testDistanceNeedsThreeSecondsAndTenMeters() {
        XCTAssertEqual(reason(elapsed: 3, distance: 10), "distance")
        XCTAssertNil(reason(elapsed: 2.9, distance: 10))
        XCTAssertNil(reason(elapsed: 3, distance: 9.9))
    }

    func testNetworkBackoffSteps() {
        let delays = (1...8).map { PublisherEmitDecision.networkRetryDelay(attempt: $0) }
        XCTAssertEqual(delays, [5, 15, 30, 60, 120, 300, 300, 300])
    }

    func testServerAndRateLimitedBackoff() {
        let delays = (1...7).map { PublisherEmitDecision.serverRetryDelay(attempt: $0) }
        XCTAssertEqual(delays, [30, 60, 120, 240, 480, 900, 900])
        XCTAssertEqual(PublisherEmitDecision.rateLimitedRetryDelay, 60)
    }
}
