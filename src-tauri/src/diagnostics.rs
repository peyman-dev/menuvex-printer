//! Diagnostics Engine: turns live printer statuses + persisted job history into actionable
//! issues. Pure function over snapshots (no I/O), so the Tauri `diagnostics` command and
//! unit tests share exactly one implementation. Every issue carries a plain-language
//! explanation and a concrete next action; nothing here invents a status — an offline
//! printer is reported offline, with the most likely causes for its connection type.

use std::collections::HashMap;

use serde::Serialize;

use crate::{
    connection_manager::{classify_error_code, FailureKind},
    print::queue::Job,
    printers::{Connection, Printer},
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticIssue {
    /// Stable machine code (same family as `AgentError` codes). The desktop UI localizes
    /// title/detail/action from this code (see `src/i18n`), so these English fields are the
    /// *technical* description shown expanded under "details" — never the primary text.
    pub code: String,
    pub severity: String,
    pub printer_id: Option<String>,
    pub title: String,
    pub detail: String,
    pub action: String,
    /// Optional extra technical context (raw error code/message from the failing job) kept
    /// out of the human-facing detail so the UI can show it only in the details section.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub technical_detail: Option<String>,
}

impl DiagnosticIssue {
    fn new(
        code: &str,
        severity: &str,
        printer_id: Option<String>,
        title: String,
        detail: String,
        action: String,
    ) -> Self {
        Self {
            code: code.into(),
            severity: severity.into(),
            printer_id,
            title,
            detail,
            action,
            technical_detail: None,
        }
    }

    fn with_technical(mut self, technical_detail: String) -> Self {
        self.technical_detail = Some(technical_detail);
        self
    }
}

fn offline_action(printer: &Printer) -> &'static str {
    match &printer.connection {
        Connection::Network { .. } => {
            "Check that the printer is powered on and on the same LAN, then press Re-check. Discovery (Add Printer → LAN) can confirm its address."
        }
        Connection::Spooler { queue_name } => {
            // Queue name is operator-visible in the OS print settings; naming it here is fine.
            let _ = queue_name;
            "Open the OS print settings and confirm the queue still exists, then check the printer is powered on and connected to the PC."
        }
        Connection::Usb { .. } => {
            "Check the USB cable and printer power, then reconnect the cable. If the printer was just plugged in, wait a few seconds and re-check."
        }
        Connection::BluetoothClassic { .. } => {
            "Make sure the printer is on and in range, and that it is still paired in the OS Bluetooth settings. In Windows, pairing creates the virtual COM port this profile needs."
        }
        Connection::Ble { .. } => {
            "Bring the printer near this computer and make sure it is powered on. BLE printers advertise only briefly, so keep the printer awake while checking."
        }
    }
}

/// Collect diagnostics from one snapshot. `bluetooth_compiled_in` / `usb_compiled_in` mirror
/// the Cargo features so a build without those transports says so (with the exact feature
/// name) instead of silently failing printers of that kind.
pub fn collect(
    printers: &[Printer],
    statuses: &HashMap<String, String>,
    jobs: &[Job],
    bluetooth_compiled_in: bool,
    usb_compiled_in: bool,
) -> Vec<DiagnosticIssue> {
    let mut issues = Vec::new();

    for printer in printers {
        let status = statuses.get(&printer.id).map(String::as_str).unwrap_or("unknown");
        match status {
            "offline" => issues.push(DiagnosticIssue::new(
                "PRINTER_OFFLINE",
                "error",
                Some(printer.id.clone()),
                format!("{} is offline", printer.name),
                format!(
                    "The agent probed this {} printer and it did not answer.",
                    printer.connection.kind()
                ),
                offline_action(printer).into(),
            )),
            "unknown" => issues.push(DiagnosticIssue::new(
                "PRINTER_STATUS_UNKNOWN",
                "warning",
                Some(printer.id.clone()),
                format!("{} could not be checked", printer.name),
                "The last connection check did not produce an answer (the transport may be unavailable in this build, or the probe timed out).".into(),
                "Press Re-check on the printer card. If it stays unknown, check the cable/range/power for its connection type.".into(),
            )),
            "error" => issues.push(DiagnosticIssue::new(
                "PRINTER_ERROR",
                "error",
                Some(printer.id.clone()),
                format!("{} reported an error", printer.name),
                "The last check of this printer returned an error state.".into(),
                "Open the printer details for the latest error code, fix the cause, then re-check.".into(),
            )),
            _ => {}
        }

        if !usb_compiled_in && matches!(printer.connection, Connection::Usb { .. }) {
            issues.push(DiagnosticIssue::new(
                "LIBUSB_FEATURE_DISABLED",
                "error",
                Some(printer.id.clone()),
                "This build has no direct USB transport".into(),
                "The printer profile uses direct USB, but this agent build was compiled without the `libusb` feature, so bytes cannot be sent to the device. Detection may still work via the OS USB listing on Linux.".into(),
                "Install a v2.0.5 build compiled with `--features libusb` (the default since 2.0.5), or use the installed OS print queue / a network printer for this device instead.".into(),
            ));
        }

        if !bluetooth_compiled_in
            && matches!(
                printer.connection,
                Connection::BluetoothClassic { .. } | Connection::Ble { .. }
            )
        {
            issues.push(DiagnosticIssue::new(
                "BLUETOOTH_FEATURE_DISABLED",
                "error",
                Some(printer.id.clone()),
                "This build has no Bluetooth transport".into(),
                "The printer profile uses Bluetooth, but this agent build was compiled without the `bluetooth` feature.".into(),
                "Install a build compiled with `--features bluetooth`, or remove this profile and use USB/LAN/spooler instead.".into(),
            ));
        }
    }

    // Failed jobs: one issue per printer with the latest classified failure, plus a hard
    // stop for uncertain outcomes (never auto-retry printing those).
    let mut latest_failed: HashMap<&str, &Job> = HashMap::new();
    for job in jobs.iter().filter(|j| j.status == "failed") {
        let entry = latest_failed.entry(job.printer_id.as_str()).or_insert(job);
        if job.created_at > entry.created_at {
            *entry = job;
        }
    }
    for (printer_id, job) in latest_failed {
        let Some(error) = &job.error else { continue };
        let name = printers
            .iter()
            .find(|p| p.id == printer_id)
            .map(|p| p.name.clone())
            .unwrap_or_else(|| printer_id.to_string());
        if error.uncertain {
            issues.push(DiagnosticIssue::new(
                "PRINT_OUTCOME_UNKNOWN",
                "error",
                Some(printer_id.to_string()),
                format!("Last job to {name} may have printed"),
                format!(
                    "Job {} failed with an uncertain outcome ({}): the data may have reached the printer.",
                    job.job_id, error.code
                ),
                "Check the paper tray before printing again, and resubmit with a new job ID if needed. Menuvex will not retry this job automatically.".into(),
            ));
            continue;
        }
        let (code, action): (&str, String) = match classify_error_code(&error.code) {
            FailureKind::PermissionRequired => (
                "PERMISSION_REQUIRED",
                format!(
                    "{}: grant the permission the OS is asking for ({}), then retry the job from the Print Queue.",
                    error.message, error.code
                ),
            ),
            FailureKind::PairingRequired => (
                "PAIRING_REQUIRED",
                "Pair the printer in the OS Bluetooth settings first, then retry the job from the Print Queue.".into(),
            ),
            FailureKind::UnsupportedProtocol => (
                "UNSUPPORTED_PROTOCOL",
                format!(
                    "This printer could not process the job data ({}). Check that the profile uses the right paper width/protocol, or test with a rendered receipt instead of raw ESC/POS.",
                    error.code
                ),
            ),
            FailureKind::Timeout => (
                "CONNECTION_TIMEOUT",
                "The printer did not answer in time. Move it closer / check power and the cable or network, then retry the job.".into(),
            ),
            FailureKind::DeviceOffline | FailureKind::Unreachable => (
                "PRINTER_UNREACHABLE",
                format!(
                    "{} Bring the printer online, then retry the job from the Print Queue.",
                    error.message
                ),
            ),
            FailureKind::Unknown => (
                "PRINT_COMMUNICATION_FAILED",
                format!(
                    "{} ({}). Open Printer Details for this printer and run a test print after fixing the cause.",
                    error.message, error.code
                ),
            ),
        };
        issues.push(
            DiagnosticIssue::new(
                code,
                "error",
                Some(printer_id.to_string()),
                format!("Last job to {name} failed"),
                format!("Job {}: {} — {}", job.job_id, error.code, error.message),
                action,
            )
            .with_technical(format!(
                "job={} error_code={} retryable={} uncertain={} message={}",
                job.job_id, error.code, error.retryable, error.uncertain, error.message
            )),
        );
    }

    issues
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::AgentError;

    fn test_printer() -> Printer {
        Printer {
            id: "p1".into(),
            name: "Counter POS".into(),
            connection: Connection::Network { host: "192.168.1.50".into(), port: 9100 },
            paper_mm: 80,
            width_dots: 576,
            copies: 1,
            cut: true,
            font_family: "Noto Sans Arabic".into(),
            font_size: 24,
            raw_passthrough: false,
            force_raw: false,
            usb_fallback_target: None,
        }
    }

    fn failed_job(error: AgentError) -> Job {
        Job {
            job_id: "order:1".into(),
            printer_id: "p1".into(),
            status: "failed".into(),
            attempts: 3,
            created_at: 10,
            next_at: 10,
            error: Some(error),
        }
    }

    #[test]
    fn offline_and_failed_jobs_produce_actionable_issues() {
        let printers = vec![test_printer()];
        let mut statuses = HashMap::new();
        statuses.insert("p1".to_string(), "offline".to_string());
        let jobs = vec![failed_job(AgentError::retry("NETWORK_TIMEOUT"))];
        let issues = collect(&printers, &statuses, &jobs, true, true);
        assert!(issues.iter().any(|i| i.code == "PRINTER_OFFLINE" && i.printer_id.as_deref() == Some("p1")));
        assert!(issues.iter().any(|i| i.code == "CONNECTION_TIMEOUT"));
        assert!(issues.iter().all(|i| !i.action.is_empty()));
    }

    #[test]
    fn uncertain_outcomes_are_never_suggested_for_retry() {
        let printers = vec![test_printer()];
        let jobs = vec![failed_job(AgentError::uncertain())];
        let issues = collect(&printers, &HashMap::new(), &jobs, true, true);
        let issue = issues.iter().find(|i| i.code == "PRINT_OUTCOME_UNKNOWN").unwrap();
        assert!(issue.action.contains("will not retry"));
    }

    #[test]
    fn usb_profile_in_a_build_without_libusb_is_reported_with_the_exact_feature() {
        let mut printer = test_printer();
        printer.connection = Connection::Usb {
            vendor_id: 0x1504,
            product_id: 6,
            serial: None,
            bus: 1,
            ports: vec![2],
            interface: 0,
            endpoint: 1,
            alternate: 0,
        };
        let mut statuses = HashMap::new();
        statuses.insert("p1".to_string(), "unknown".to_string());
        let issues = collect(&[printer], &statuses, &[], true, false);
        let issue = issues
            .iter()
            .find(|i| i.code == "LIBUSB_FEATURE_DISABLED")
            .expect("missing libusb must be reported, not hidden");
        assert!(issue.action.contains("--features libusb"));
        // The same profile in a libusb build (v2.0.5 default) gets no such issue.
        let issues = collect(
            &[test_printer_with_usb()],
            &statuses,
            &[],
            true,
            true,
        );
        assert!(!issues.iter().any(|i| i.code == "LIBUSB_FEATURE_DISABLED"));
    }

    fn test_printer_with_usb() -> Printer {
        let mut printer = test_printer();
        printer.connection = Connection::Usb {
            vendor_id: 0x1504,
            product_id: 6,
            serial: None,
            bus: 1,
            ports: vec![2],
            interface: 0,
            endpoint: 1,
            alternate: 0,
        };
        printer
    }

    #[test]
    fn healthy_snapshot_has_no_issues() {
        let printers = vec![test_printer()];
        let mut statuses = HashMap::new();
        statuses.insert("p1".to_string(), "online".to_string());
        assert!(collect(&printers, &statuses, &[], true, true).is_empty());
    }
}
