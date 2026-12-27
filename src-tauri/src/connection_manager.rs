//! Connection Manager policy: failure classification and reconnect backoff.
//!
//! This module owns *decisions*, not I/O. Transports report stable error codes; the
//! connection manager turns a code into a failure kind the UI/diagnostics can act on, and
//! turns an attempt counter into an exponential-backoff delay. Keeping the policy pure makes
//! it unit-testable without any hardware and guarantees every transport retries (or refuses
//! to retry) in exactly the same way.
//!
//! Safety rule inherited from the print queue: an *uncertain* outcome (bytes may already have
//! reached the printer) is never auto-retried. Only pre-send failures (unreachable, timeout
//! before/during a connection attempt that wrote nothing, device offline) are retryable.

use serde::Serialize;

/// Coarse classification of a transport/connection failure.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailureKind {
    /// The OS/user must grant access (BlueZ agent, Windows permission prompt, USB denied…).
    PermissionRequired,
    /// The device exists but is not paired/bonded yet.
    PairingRequired,
    /// The device did not answer in time.
    Timeout,
    /// Nothing answered at the address (network unreachable, radio out of range…).
    Unreachable,
    /// The device answered but cannot process this document/protocol.
    UnsupportedProtocol,
    /// The device is known but currently off/absent.
    DeviceOffline,
    /// Anything else; treated as a plain error, not retried automatically.
    Unknown,
}

/// Classify a stable agent error code. Matching is substring-based on the
/// `SCREAMING_SNAKE` codes the transports emit, so new codes slot in without code changes.
pub fn classify_error_code(code: &str) -> FailureKind {
    let upper = code.to_ascii_uppercase();
    if upper.contains("PERMISSION") || upper.contains("ACCESS_DENIED") || upper.contains("UNAUTHORIZED") {
        FailureKind::PermissionRequired
    } else if upper.contains("PAIR") {
        FailureKind::PairingRequired
    } else if upper.contains("UNSUPPORTED") || upper.contains("NOT_SUPPORTED") {
        FailureKind::UnsupportedProtocol
    } else if upper.contains("TIMEOUT") || upper.contains("TIMED_OUT") {
        FailureKind::Timeout
    } else if upper.contains("OFFLINE") || upper.contains("NOT_FOUND") || upper.contains("UNAVAILABLE") {
        FailureKind::DeviceOffline
    } else if upper.contains("UNREACHABLE")
        || upper.contains("CONNECTION_FAILED")
        || upper.contains("CONNECTION_ERROR")
        || upper.contains("IO_ERROR")
    {
        FailureKind::Unreachable
    } else {
        FailureKind::Unknown
    }
}

/// Exponential-backoff reconnect policy with a hard cap.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReconnectPolicy {
    pub base_delay_ms: u64,
    pub max_delay_ms: u64,
    pub max_attempts: u32,
}

impl Default for ReconnectPolicy {
    fn default() -> Self {
        Self { base_delay_ms: 1_000, max_delay_ms: 60_000, max_attempts: 5 }
    }
}

impl ReconnectPolicy {
    /// Delay before retry number `attempt` (0-based): base × 2^attempt, capped.
    pub fn delay_ms(&self, attempt: u32) -> u64 {
        let shifted = self
            .base_delay_ms
            .checked_shl(attempt.min(32))
            .unwrap_or(u64::MAX);
        shifted.min(self.max_delay_ms)
    }

    /// Whether another attempt is allowed for this failure kind. Permission, pairing and
    /// unsupported-protocol failures need a human or a configuration change — retrying the
    /// same way would only spin. Uncertain print outcomes never reach this function (the
    /// queue refuses to re-send them), and pre-send failures retry within the attempt cap.
    pub fn should_retry(&self, attempt: u32, kind: FailureKind) -> bool {
        attempt < self.max_attempts
            && matches!(kind, FailureKind::Timeout | FailureKind::Unreachable | FailureKind::DeviceOffline)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_codes_classify_to_actionable_kinds() {
        assert_eq!(classify_error_code("USB_ACCESS_DENIED"), FailureKind::PermissionRequired);
        assert_eq!(classify_error_code("BLUETOOTH_PAIRING_REQUIRED"), FailureKind::PairingRequired);
        assert_eq!(classify_error_code("NETWORK_TIMEOUT"), FailureKind::Timeout);
        assert_eq!(classify_error_code("NETWORK_CONNECTION_FAILED"), FailureKind::Unreachable);
        assert_eq!(classify_error_code("UNSUPPORTED_CONNECTION_TYPE"), FailureKind::UnsupportedProtocol);
        assert_eq!(classify_error_code("PRINTER_OFFLINE"), FailureKind::DeviceOffline);
        assert_eq!(classify_error_code("PRINT_OUTCOME_UNKNOWN"), FailureKind::Unknown);
    }

    #[test]
    fn backoff_grows_exponentially_and_caps() {
        let policy = ReconnectPolicy::default();
        assert_eq!(policy.delay_ms(0), 1_000);
        assert_eq!(policy.delay_ms(1), 2_000);
        assert_eq!(policy.delay_ms(2), 4_000);
        assert_eq!(policy.delay_ms(30), 60_000);
    }

    #[test]
    fn only_transient_failures_retry() {
        let policy = ReconnectPolicy::default();
        assert!(policy.should_retry(0, FailureKind::Timeout));
        assert!(policy.should_retry(4, FailureKind::Unreachable));
        assert!(!policy.should_retry(5, FailureKind::Timeout));
        assert!(!policy.should_retry(0, FailureKind::PermissionRequired));
        assert!(!policy.should_retry(0, FailureKind::PairingRequired));
        assert!(!policy.should_retry(0, FailureKind::UnsupportedProtocol));
    }
}
