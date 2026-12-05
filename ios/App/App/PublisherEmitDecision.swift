import CoreLocation
import Foundation

/// The publisher's rules for which positions are cloaked, which fixes become samples and how long a
/// failed upload waits.
enum PublisherEmitDecision {
    struct CloakZone: Codable, Equatable {
        let lat: Double
        let lon: Double
        let radiusMeters: Double
    }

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

    /// The one zone test, for new fixes and queued samples alike. The edge counts as inside.
    static func isCloaked(_ location: CLLocation, by zones: [CloakZone]) -> Bool {
        zones.contains { zone in
            location.distance(from: CLLocation(latitude: zone.lat, longitude: zone.lon)) <= zone.radiusMeters
        }
    }

    /// Splits queued samples into those to keep and those inside a zone, both in their original order.
    static func splitByCloakZones<Sample>(
        _ samples: [Sample],
        zones: [CloakZone],
        location: (Sample) -> CLLocation
    ) -> (kept: [Sample], dropped: [Sample]) {
        var kept: [Sample] = []
        var dropped: [Sample] = []
        for sample in samples {
            if isCloaked(location(sample), by: zones) {
                dropped.append(sample)
            } else {
                kept.append(sample)
            }
        }
        return (kept, dropped)
    }

    /// Base delay before jitter; `attempt` starts at 1.
    static func networkRetryDelay(attempt: Int) -> TimeInterval {
        networkBackoffSeconds[min(attempt, networkBackoffSeconds.count) - 1]
    }

    static func serverRetryDelay(attempt: Int) -> TimeInterval {
        min(30 * pow(2, Double(attempt - 1)), 15 * 60)
    }
}
