import Foundation

/// The one tracking state of the Adaptive engine, and the only rules for leaving it.
/// `AdaptiveLocationService` performs the returned effects.
enum AdaptiveTrackingState: CaseIterable {
    case off
    /// Precise mode, waiting for a fresh accurate fix.
    case acquiringFix
    case precise
    /// Standard updates are stopped; the wake region and significant-change monitoring are armed.
    case powerSaving
    /// iOS paused the standard session and a restart was requested; no fix has arrived since.
    case pausedBySystem

    enum Event: CaseIterable {
        /// A start that must (re)enter precise mode.
        case start
        /// Re-apply the current mode (authorization granted, or a power-saving relaunch).
        case reapply
        /// Region exit, movement or trusted motion while power saving.
        case wake
        /// The idle window passed without meaningful movement.
        case stationary
        /// `Context.highFrequency` holds the new value.
        case highFrequencyChanged
        case freshFix
        case systemPaused
        case systemResumed
        /// Live stop or snooze.
        case stop
    }

    enum Effect: Equatable {
        case startStandardUpdates
        case stopStandardUpdates
        /// Wake region and significant-change monitoring.
        case armWakeMonitors
        case disarmWakeMonitors
        case scheduleStationaryTimer
        case cancelStationaryTimer
    }

    struct Context {
        let highFrequency: Bool
        let hasAnchor: Bool
    }

    struct Transition: Equatable {
        let state: AdaptiveTrackingState
        let effects: [Effect]
    }

    static func transition(from state: AdaptiveTrackingState, event: Event, context: Context) -> Transition {
        let unchanged = Transition(state: state, effects: [])
        let enterPowerSaving = Transition(
            state: .powerSaving,
            effects: [.cancelStationaryTimer, .stopStandardUpdates, .armWakeMonitors]
        )
        // `acquiringFix` and `precise` already have a running standard session.
        let sessionRunning = state == .acquiringFix || state == .precise
        let enterPrecise = Transition(
            state: .acquiringFix,
            effects: [.disarmWakeMonitors]
                + (sessionRunning ? [] : [.startStandardUpdates])
                + [.scheduleStationaryTimer]
        )
        let inPreciseMode = sessionRunning || state == .pausedBySystem

        switch event {
        case .start:
            return enterPrecise
        case .reapply:
            guard state == .powerSaving else { return enterPrecise }
            return Transition(state: .powerSaving, effects: [.stopStandardUpdates, .armWakeMonitors])
        case .wake:
            return state == .powerSaving ? enterPrecise : unchanged
        case .stationary:
            guard inPreciseMode, !context.highFrequency else { return unchanged }
            guard context.hasAnchor else {
                return Transition(state: state, effects: [.scheduleStationaryTimer])
            }
            return enterPowerSaving
        case .highFrequencyChanged:
            if context.highFrequency {
                if state == .powerSaving || state == .pausedBySystem { return enterPrecise }
                guard sessionRunning else { return unchanged }
                return Transition(state: .acquiringFix, effects: [.scheduleStationaryTimer])
            }
            return inPreciseMode ? Transition(state: state, effects: [.scheduleStationaryTimer]) : unchanged
        case .freshFix:
            return inPreciseMode ? Transition(state: .precise, effects: []) : unchanged
        case .systemPaused:
            guard inPreciseMode else { return unchanged }
            // Only `precise` has a fresh fix. Before one arrives the anchor may be where the phone
            // already left, and a wake region centred there might never fire.
            if state == .precise, !context.highFrequency, context.hasAnchor { return enterPowerSaving }
            return Transition(state: .pausedBySystem, effects: [.startStandardUpdates, .scheduleStationaryTimer])
        case .systemResumed:
            if state == .powerSaving {
                return Transition(state: state, effects: [.stopStandardUpdates])
            }
            return state == .pausedBySystem ? Transition(state: .acquiringFix, effects: []) : unchanged
        case .stop:
            return Transition(
                state: .off,
                effects: [.cancelStationaryTimer, .stopStandardUpdates, .disarmWakeMonitors]
            )
        }
    }
}
