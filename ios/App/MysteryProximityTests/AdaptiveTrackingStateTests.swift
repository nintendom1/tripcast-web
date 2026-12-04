import XCTest

final class AdaptiveTrackingStateTests: XCTestCase {
    private typealias State = AdaptiveTrackingState
    private typealias Event = AdaptiveTrackingState.Event
    private typealias Effect = AdaptiveTrackingState.Effect
    private typealias Transition = AdaptiveTrackingState.Transition

    private let enterPrecise = Transition(
        state: .acquiringFix,
        effects: [.disarmWakeMonitors, .startStandardUpdates, .scheduleStationaryTimer]
    )
    private let reenterPrecise = Transition(
        state: .acquiringFix,
        effects: [.disarmWakeMonitors, .scheduleStationaryTimer]
    )
    private let enterPowerSaving = Transition(
        state: .powerSaving,
        effects: [.cancelStationaryTimer, .stopStandardUpdates, .armWakeMonitors]
    )
    private let stopped = Transition(
        state: .off,
        effects: [.cancelStationaryTimer, .stopStandardUpdates, .disarmWakeMonitors]
    )

    private func next(
        _ state: State,
        _ event: Event,
        highFrequency: Bool = false,
        hasAnchor: Bool = true
    ) -> Transition {
        State.transition(
            from: state,
            event: event,
            context: .init(highFrequency: highFrequency, hasAnchor: hasAnchor)
        )
    }

    /// Every (state, event) pair, not high-frequency with an anchor.
    func testEveryStateAndEventPair() {
        func same(_ state: State, _ effects: [Effect] = []) -> Transition {
            Transition(state: state, effects: effects)
        }
        let pausedScheduled = same(.pausedBySystem, [.scheduleStationaryTimer])
        let restarted = same(.pausedBySystem, [.startStandardUpdates, .scheduleStationaryTimer])
        // Columns: off, acquiringFix, precise, powerSaving, pausedBySystem.
        let table: [Event: [Transition]] = [
            .start: [enterPrecise, reenterPrecise, reenterPrecise, enterPrecise, enterPrecise],
            .reapply: [enterPrecise, reenterPrecise, reenterPrecise,
                       same(.powerSaving, [.stopStandardUpdates, .armWakeMonitors]), enterPrecise],
            .wake: [same(.off), same(.acquiringFix), same(.precise), enterPrecise, same(.pausedBySystem)],
            .stationary: [same(.off), enterPowerSaving, enterPowerSaving, same(.powerSaving), enterPowerSaving],
            .highFrequencyChanged: [same(.off), same(.acquiringFix, [.scheduleStationaryTimer]),
                                    same(.precise, [.scheduleStationaryTimer]), same(.powerSaving), pausedScheduled],
            .freshFix: [same(.off), same(.precise), same(.precise), same(.powerSaving), same(.precise)],
            .systemPaused: [same(.off), restarted, enterPowerSaving, same(.powerSaving), restarted],
            .systemResumed: [same(.off), same(.acquiringFix), same(.precise),
                             same(.powerSaving, [.stopStandardUpdates]), same(.acquiringFix)],
            .stop: Array(repeating: stopped, count: 5)
        ]
        XCTAssertEqual(table.count, Event.allCases.count)
        for event in Event.allCases {
            for (index, state) in State.allCases.enumerated() {
                XCTAssertEqual(next(state, event), table[event]?[index], "\(state) \(event)")
            }
        }
    }

    func testHighFrequencyOnEntersAcquiringFix() {
        XCTAssertEqual(next(.off, .highFrequencyChanged, highFrequency: true), Transition(state: .off, effects: []))
        for state in [State.acquiringFix, .precise] {
            XCTAssertEqual(
                next(state, .highFrequencyChanged, highFrequency: true),
                Transition(state: .acquiringFix, effects: [.scheduleStationaryTimer])
            )
        }
        XCTAssertEqual(next(.powerSaving, .highFrequencyChanged, highFrequency: true), enterPrecise)
        XCTAssertEqual(next(.pausedBySystem, .highFrequencyChanged, highFrequency: true), enterPrecise)
    }

    func testPauseWhilePreciseWithAnchorEntersPowerSavingWithWakeMonitorsArmed() {
        let result = next(.precise, .systemPaused)
        XCTAssertEqual(result.state, .powerSaving)
        XCTAssertTrue(result.effects.contains(.armWakeMonitors))
    }

    func testPauseWhileHighFrequencyOrWithoutAnchorRestartsStandardUpdates() {
        for state in [State.acquiringFix, .precise, .pausedBySystem] {
            for (highFrequency, hasAnchor) in [(true, true), (true, false), (false, false)] {
                let result = next(state, .systemPaused, highFrequency: highFrequency, hasAnchor: hasAnchor)
                XCTAssertEqual(result.state, .pausedBySystem)
                XCTAssertTrue(result.effects.contains(.startStandardUpdates))
            }
        }
    }

    func testPauseBeforeAFreshFixRestartsInsteadOfTrustingTheStaleAnchor() {
        for state in [State.acquiringFix, .pausedBySystem] {
            XCTAssertEqual(
                next(state, .systemPaused, hasAnchor: true),
                Transition(state: .pausedBySystem, effects: [.startStandardUpdates, .scheduleStationaryTimer]),
                "\(state)"
            )
        }
    }

    func testStationaryNeverEntersPowerSavingWhileHighFrequencyOrWithoutAnchor() {
        XCTAssertEqual(next(.precise, .stationary, highFrequency: true), Transition(state: .precise, effects: []))
        XCTAssertEqual(
            next(.precise, .stationary, hasAnchor: false),
            Transition(state: .precise, effects: [.scheduleStationaryTimer])
        )
    }

    /// From every state some event starts standard updates or arms the wake monitors.
    func testEveryStateHasAPathBackToFixes() {
        for state in State.allCases {
            let recovers = Event.allCases.contains { event in
                let result = next(state, event)
                return result.state != .off
                    && (result.effects.contains(.startStandardUpdates) || result.effects.contains(.armWakeMonitors))
            }
            XCTAssertTrue(recovers, "\(state)")
        }
    }
}
