import Foundation

/// The publisher's rules for which fixes become samples and how long a failed upload waits.
enum PublisherEmitDecision {
    static let minimumInterval: TimeInterval = 3
    static let heartbeatInterval: TimeInterval = 60
    static let minimumDistanceMeters: Double = 10
    static let minimumBearingDistanceMeters: Double = 3
    static let turnThresholdDegrees = 18.0

    private static let networkBackoffSeconds: [TimeInterval] = [5, 15, 30, 60, 120, 300]
    static let rateLimitedRetryDelay: TimeInterval = 60

    /// The reason to emit this fix, or nil to drop it. A forced reason always wins.
    static func reason(
        forced: String?,
        hasPreviousEmission: Bool,
        elapsed: TimeInterval,
        distanceMeters: Double,
        bearingDelta: Double
    ) -> String? {
        if let forced { return forced }
        if !hasPreviousEmission { return "force" }
        if elapsed >= heartbeatInterval { return "heartbeat" }
        guard elapsed >= minimumInterval else { return nil }
        if distanceMeters >= minimumBearingDistanceMeters && bearingDelta >= turnThresholdDegrees { return "turn" }
        if distanceMeters >= minimumDistanceMeters { return "distance" }
        return nil
    }

    /// Base delay before jitter; `attempt` starts at 1.
    static func networkRetryDelay(attempt: Int) -> TimeInterval {
        networkBackoffSeconds[min(attempt, networkBackoffSeconds.count) - 1]
    }

    static func serverRetryDelay(attempt: Int) -> TimeInterval {
        min(30 * pow(2, Double(attempt - 1)), 15 * 60)
    }
}
