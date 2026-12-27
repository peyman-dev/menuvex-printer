//! Platform Abstraction Layer (PAL) — the small set of operating-system facts the rest of the
//! agent is allowed to depend on. Hardware code asks this module instead of sprinkling
//! `cfg!(target_os = ...)` through transports, so a future mobile target only has to provide
//! new answers here (and in the transport adapters), not rewrite business logic.

/// Machine OS identifier (`"windows"`, `"macos"`, `"linux"`, `"android"`, `"ios"`, ...).
pub fn os_name() -> &'static str {
    std::env::consts::OS
}

/// Human-readable desktop OS name for operator-facing text.
pub fn os_display_name() -> &'static str {
    match os_name() {
        "windows" => "Windows",
        "macos" => "macOS",
        "linux" => "Linux",
        "android" => "Android",
        "ios" => "iOS",
        other => other,
    }
}

/// Whether this build targets a desktop-class OS (the current shipping targets).
pub fn is_desktop_os() -> bool {
    matches!(os_name(), "windows" | "macos" | "linux")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn os_name_is_never_empty() {
        assert!(!os_name().is_empty());
        assert!(!os_display_name().is_empty());
    }
}
