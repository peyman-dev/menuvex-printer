//! Platform Abstraction Layer (PAL) — the small set of operating-system facts the rest of the
//! agent is allowed to depend on. Hardware code asks this module instead of sprinkling
//! `cfg!(target_os = ...)` through transports, so a future mobile target only has to provide
//! new answers here (and in the transport adapters), not rewrite business logic.

use serde::Serialize;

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

/// Raw compile-target architecture (`"x86_64"`, `"aarch64"`, ...).
pub fn arch_name() -> &'static str {
    std::env::consts::ARCH
}

/// Friendly architecture label used in diagnostics and the release matrix
/// (`"AMD64"` / `"ARM64"`); unknown targets keep their raw name.
pub fn arch_display_name() -> &'static str {
    match arch_name() {
        "x86_64" => "AMD64",
        "aarch64" => "ARM64",
        "x86" => "x86",
        other => other,
    }
}

/// Facts about the host the agent is running on — what support and the Home screen show so an
/// operator (or a technician on the phone) can say exactly which machine failed: OS, CPU
/// architecture and, on Linux, the distribution detected from `/etc/os-release` (e.g. Q4OS
/// 6.10 Trinity on Debian 13 Trixie, Ubuntu 24.04, ...). No hardware identifiers beyond the
/// OS/distro names are collected.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    /// Short OS id (`"linux"`, `"windows"`, `"macos"`, ...).
    pub os: &'static str,
    /// Human-readable OS name.
    pub os_display_name: &'static str,
    /// Raw target architecture (`"x86_64"`, `"aarch64"`, ...).
    pub arch: &'static str,
    /// Friendly architecture (`"AMD64"`, `"ARM64"`, ...).
    pub arch_display: &'static str,
    /// Linux distribution id from os-release `ID=` (`"q4os"`, `"debian"`, `"ubuntu"`, ...),
    /// empty on non-Linux systems.
    pub distro_id: String,
    /// Linux distribution name (`"Q4OS"`, `"Debian GNU/Linux"`, ...), empty off Linux.
    pub distro_name: String,
    /// Linux distribution version (`VERSION_ID`, e.g. `"13"` or `"6.10"`), empty off Linux.
    pub distro_version: String,
    /// os-release `PRETTY_NAME` when available (e.g. `"Q4OS 6.10 Trinity"`); falls back to
    /// the OS display name on other platforms.
    pub pretty_name: String,
}

/// Parse `/etc/os-release` content into distro facts. Pure function so the mandatory
/// Q4OS 6.10 / Debian 13 parser behaviour is unit-testable without the target machine.
pub fn parse_os_release(content: &str) -> (String, String, String, String) {
    let (mut id, mut name, mut version, mut pretty) =
        (String::new(), String::new(), String::new(), String::new());
    for line in content.lines() {
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let value = value.trim().trim_matches('"');
        match key.trim() {
            "ID" => id = value.to_string(),
            "NAME" => name = value.to_string(),
            "VERSION_ID" => version = value.to_string(),
            "PRETTY_NAME" => pretty = value.to_string(),
            _ => {}
        }
    }
    (id, name, version, pretty)
}

/// Detect the current host. On Linux this reads `/etc/os-release` (present on Q4OS, Debian,
/// Ubuntu and every mainstream derivative); missing/unreadable files degrade to empty distro
/// fields instead of an error — detection must never stop the agent from starting.
pub fn host_info() -> HostInfo {
    let (distro_id, distro_name, distro_version, pretty) = if cfg!(target_os = "linux") {
        match std::fs::read_to_string("/etc/os-release") {
            Ok(content) => parse_os_release(&content),
            Err(_) => (String::new(), String::new(), String::new(), String::new()),
        }
    } else {
        (String::new(), String::new(), String::new(), String::new())
    };
    let pretty_name = if pretty.trim().is_empty() {
        os_display_name().to_string()
    } else {
        pretty
    };
    HostInfo {
        os: os_name(),
        os_display_name: os_display_name(),
        arch: arch_name(),
        arch_display: arch_display_name(),
        distro_id,
        distro_name,
        distro_version,
        pretty_name,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn os_name_is_never_empty() {
        assert!(!os_name().is_empty());
        assert!(!os_display_name().is_empty());
    }

    #[test]
    fn architecture_labels_match_the_release_matrix() {
        match arch_name() {
            "x86_64" => assert_eq!(arch_display_name(), "AMD64"),
            "aarch64" => assert_eq!(arch_display_name(), "ARM64"),
            _ => assert!(!arch_display_name().is_empty()),
        }
    }

    #[test]
    fn os_release_parser_reads_the_q4os_610_trinity_target() {
        // Mandatory validation target: OKPOS K-9000, Q4OS 6.10 Trinity on Debian 13 (Trixie).
        let content = "\
PRETTY_NAME=\"Q4OS 6.10 Trinity\"\n\
NAME=\"Q4OS\"\n\
VERSION_ID=\"6.10\"\n\
ID=q4os\n\
ID_LIKE=debian\n";
        let (id, name, version, pretty) = parse_os_release(content);
        assert_eq!(id, "q4os");
        assert_eq!(name, "Q4OS");
        assert_eq!(version, "6.10");
        assert_eq!(pretty, "Q4OS 6.10 Trinity");
    }

    #[test]
    fn os_release_parser_reads_debian_13_trixie() {
        let content = "\
PRETTY_NAME=\"Debian GNU/Linux 13 (trixie)\"\n\
NAME=\"Debian GNU/Linux\"\n\
VERSION_ID=\"13\"\n\
ID=debian\n";
        let (id, name, version, pretty) = parse_os_release(content);
        assert_eq!(id, "debian");
        assert_eq!(name, "Debian GNU/Linux");
        assert_eq!(version, "13");
        assert_eq!(pretty, "Debian GNU/Linux 13 (trixie)");
    }

    #[test]
    fn host_info_is_always_populated() {
        let info = host_info();
        assert!(!info.os.is_empty());
        assert!(!info.arch.is_empty());
        assert!(!info.pretty_name.is_empty());
    }
}
