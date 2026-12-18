use base64::Engine;
use serde::{ Deserialize, Serialize };
use crate::error::{ AgentError, Result };
pub const VERSION: u8 = 1;
/// A `page` document carries the finished receipt image and its HTML copy, so the wire limit is
/// larger than the semantic-document limit; each document field is bounded separately.
pub const MAX_MESSAGE: usize = 12 * 1024 * 1024;
/// Largest accepted base64 page image (`page.png`); decoded PNGs are further bounded by rows.
pub const MAX_PAGE_PNG: usize = 8 * 1024 * 1024;
/// Largest accepted HTML copy of a page.
pub const MAX_PAGE_HTML: usize = 1024 * 1024;
pub fn valid_id(s: &str) -> bool {
    !s.is_empty() &&
        s.len() <= 128 &&
        s.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_: .".contains(&c)) &&
        !s.contains(' ')
}
pub fn text_ok(s: &str, limit: usize) -> bool {
    s.len() <= limit && !s.chars().any(|c| c.is_control() && c != '\n')
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InvoiceItem {
    pub name: String,
    pub quantity: u32,
    pub unit_price: u64,
}
/// Invoice payload. Only `storeName`, `orderNumber`, `items` and `total` are required; every
/// other field is optional and is printed only when the adapter supplies it. The agent never
/// invents business data: no currency word, subtotal or date is computed locally.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InvoiceData {
    pub store_name: String,
    pub order_number: String,
    pub items: Vec<InvoiceItem>,
    pub total: u64,
    #[serde(default)] pub footer: String,
    /// Document title shown next to the slip number, e.g. "فاکتور فروش" or "بلیط آشپزخانه".
    #[serde(default)] pub title: String,
    #[serde(default)] pub address: String,
    #[serde(default)] pub phone: String,
    #[serde(default)] pub date: String,
    #[serde(default)] pub status: String,
    #[serde(default)] pub order_type: String,
    #[serde(default)] pub table: String,
    #[serde(default)] pub note: String,
    /// Currency word appended to amounts, e.g. "تومان". Amounts print bare when empty.
    #[serde(default)] pub currency: String,
    /// Items subtotal as sent by the adapter; the agent never derives it from the items.
    #[serde(default)] pub subtotal: Option<u64>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Document {
    Invoice {
        data: InvoiceData,
    },
    Receipt {
        lines: Vec<String>,
    },
    /// The finished page, exactly as the PWA shows it on screen: `png` is that page rendered at
    /// the printer's `widthDots` and base64-encoded, `html` is the same page as markup (used by the
    /// Legacy Windows agent when it cannot decode the image). The page is printed as received, so
    /// the paper cannot drift from the website design. At least one field must be present.
    Page {
        #[serde(default)] png: String,
        #[serde(default)] html: String,
    },
    /// The website's own ESC/POS bytes, transported verbatim: no rendering, no font substitution
    /// and no added initialize/feed/cut. This is the document a MenuVex site already sends to a
    /// LAN printer over 9100; sending the same bytes to the agent makes a spooler/USB printer print
    /// the identical receipt instead of one the agent designed itself.
    Escpos {
        /// Byte values, e.g. `[27, 64]`. Convenient for short command sequences.
        #[serde(default)] commands: Vec<u8>,
        /// Base64 of the rest of the byte stream. Use this for raster receipts: a JSON number
        /// array is much larger than the binary payload.
        #[serde(default)] data: String,
    },
}
/// Upper bound for the decoded raw ESC/POS document (its base64 wire value inflates by 4/3).
pub const MAX_ESCPOS: usize = 1024 * 1024;
/// Known ESC/POS command headers. Requiring a recognized command keeps arbitrary binary from being
/// handed to a printer driver as if it were a printer program.
const ESCPOS_SIGNATURES: &[&[u8]] = &[
    &[0x1b, 0x40],       // ESC @ (initialize)
    &[0x1b, 0x21],       // ESC ! (print mode)
    &[0x1b, 0x61],       // ESC a (alignment)
    &[0x1b, 0x45],       // ESC E (emphasis)
    &[0x1b, 0x4d],       // ESC M (font)
    &[0x1b, 0x2d],       // ESC - (underline)
    &[0x1b, 0x64],       // ESC d (feed)
    &[0x1b, 0x74],       // ESC t (code page)
    &[0x1d, 0x21],       // GS ! (character size)
    &[0x1d, 0x28],       // GS ( (extended command)
    &[0x1d, 0x48],       // GS H (HRI position)
    &[0x1d, 0x56],       // GS V (cut)
    &[0x1d, 0x68],       // GS h (barcode height)
    &[0x1d, 0x77],       // GS w (barcode width)
    &[0x1d, 0x76, 0x30], // GS v 0 (raster image)
    &[0x1c, 0x26],       // FS & (kanji mode)
    &[0x1c, 0x43],       // FS C (kanji code)
    &[0x10, 0x04],       // DLE EOT (status query)
];
impl Document {
    /// The exact bytes of a raw ESC/POS document: `commands` first, then the decoded `data`.
    /// Nothing is added, reordered or removed, and any other document type is a programming error.
    pub fn escpos_bytes(&self) -> Result<Vec<u8>> {
        let Self::Escpos { commands, data } = self else {
            return Err(AgentError::new("INVALID_JOB", "Not a raw ESC/POS document"));
        };
        let encoded = data.trim();
        let decoded = if encoded.is_empty() {
            Vec::new()
        } else {
            base64::engine::general_purpose::STANDARD.decode(encoded).map_err(|_| {
                AgentError::new("RAW_ESC_POS_INVALID", "Raw ESC/POS payload is not valid base64")
            })?
        };
        let mut bytes = commands.clone();
        bytes.extend(decoded);
        if bytes.is_empty() {
            return Err(AgentError::new(
                "RAW_ESC_POS_INVALID",
                "Raw ESC/POS document carries no bytes",
            ));
        }
        if bytes.len() > MAX_ESCPOS {
            return Err(AgentError::new(
                "RAW_PAYLOAD_TOO_LARGE",
                &format!("Raw ESC/POS document exceeds the {MAX_ESCPOS}-byte limit"),
            ));
        }
        if !ESCPOS_SIGNATURES.iter().any(|s| bytes.starts_with(s)) {
            return Err(AgentError::new(
                "RAW_ESC_POS_INVALID",
                "Raw ESC/POS document does not start with a recognized ESC/POS command",
            ));
        }
        Ok(bytes)
    }
    pub fn validate(&self) -> Result<()> {
        if matches!(self, Self::Escpos { .. }) {
            self.escpos_bytes()?;
        }
        let valid = match self {
            Self::Invoice { data } =>
                text_ok(&data.store_name, 300) &&
                    text_ok(&data.order_number, 128) &&
                    text_ok(&data.footer, 1000) &&
                    text_ok(&data.title, 128) &&
                    text_ok(&data.address, 500) &&
                    text_ok(&data.phone, 64) &&
                    text_ok(&data.date, 64) &&
                    text_ok(&data.status, 128) &&
                    text_ok(&data.order_type, 128) &&
                    text_ok(&data.table, 64) &&
                    text_ok(&data.note, 500) &&
                    text_ok(&data.currency, 32) &&
                    data.subtotal.map_or(true, |v| v <= 9_000_000_000_000) &&
                    !data.items.is_empty() &&
                    data.items.len() <= 100 &&
                    data.total <= 9_000_000_000_000 &&
                    data.items
                        .iter()
                        .all(
                            |i|
                                text_ok(&i.name, 300) &&
                                !i.name.is_empty() &&
                                i.quantity > 0 &&
                                i.quantity <= 9999 &&
                                i.unit_price <= 900_000_000
                        ),
            Self::Receipt { lines } =>
                !lines.is_empty() && lines.len() <= 100 && lines.iter().all(|s| text_ok(s, 500)),
            Self::Page { png, html } => {
                // Markup is laid out by an HTML engine on the operator's PC: it may reference the
                // printer it prints on, but no script, frame or remote resource.
                let lower = html.to_ascii_lowercase();
                (!png.is_empty() || !html.is_empty()) &&
                    png.len() <= MAX_PAGE_PNG &&
                    html.len() <= MAX_PAGE_HTML &&
                    ["<script", "javascript:", "vbscript:", "<iframe", "<frame", "<object",
                        "<embed", "<applet", "<link", "<meta", "-moz-binding", "expression("]
                        .iter()
                        .all(|forbidden| !lower.contains(forbidden))
            }
            // Bounds, base64 and the command signature were already checked by `escpos_bytes`.
            Self::Escpos { .. } => true,
        };
        if valid {
            Ok(())
        } else {
            Err(AgentError::new("INVALID_JOB", "Document limits or text validation failed"))
        }
    }
    /// Plain-text projection of the document for diagnostics and tests. This is **not** the
    /// printed design: paper output is produced by [`crate::print::layout`], which draws its own
    /// separators as pixels and keeps Persian on the right and amounts on the left margin.
    pub fn lines(&self) -> Vec<String> {
        match self {
            Self::Receipt { lines } => lines.clone(),
            Self::Invoice { data: d } => {
                let mut lines = vec![
                    d.store_name.clone(),
                    format!("سفارش: {}", d.order_number),
                    "-".repeat(16)
                ];
                for (label, value) in [
                    ("تاریخ", &d.date),
                    ("وضعیت", &d.status),
                    ("نوع سفارش", &d.order_type),
                    ("میز", &d.table),
                ] {
                    if !value.trim().is_empty() {
                        lines.push(format!("{label}: {value}"));
                    }
                }
                for i in &d.items {
                    lines.push(i.name.clone());
                    lines.push(
                        format!(
                            "{} × {} = {}",
                            i.quantity,
                            i.unit_price,
                            (i.quantity as u64) * i.unit_price
                        )
                    );
                }
                lines.push("-".repeat(16));
                lines.push(format!("جمع: {}", d.total));
                lines.push(d.footer.clone());
                lines
            }
            // Diagnostics only: a page is a picture, so there is no text projection of it.
            Self::Page { .. } => vec!["[page]".into()],
            // Diagnostics only: the raw bytes are the design, they are never projected to text.
            Self::Escpos { commands, data } =>
                vec![
                    format!(
                        "<raw ESC/POS passthrough: {} inline byte(s), {} base64 char(s)>",
                        commands.len(),
                        data.trim().len()
                    )
                ],
        }
    }
}
impl Document {
    /// Wire tag of the document (`invoice`, `receipt`, `page`, `escpos`).
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Invoice { .. } => "invoice",
            Self::Receipt { .. } => "receipt",
            Self::Page { .. } => "page",
            Self::Escpos { .. } => "escpos",
        }
    }
}
#[derive(Debug)]
pub struct Request {
    pub version: u8,
    pub request_id: String,
    pub command: Command,
}
#[derive(Debug, Deserialize)]
#[serde(tag = "type", deny_unknown_fields)]
pub enum Command {
    #[serde(rename = "hello")] Hello,
    #[serde(rename = "authenticate")] Authenticate {
        proof: String,
    },
    #[serde(rename = "ping")] Ping,
    #[serde(rename = "agent.status")] AgentStatus,
    #[serde(rename = "printers.list")] PrintersList,
    #[serde(rename = "printer.get")] PrinterGet {
        #[serde(rename = "printerId")] printer_id: String,
    },
    #[serde(rename = "printer.test")] PrinterTest {
        #[serde(rename = "printerId")] printer_id: String,
        #[serde(rename = "jobId")] job_id: String,
    },
    #[serde(rename = "print")] Print {
        #[serde(rename = "printerId")] printer_id: String,
        #[serde(rename = "jobId")] job_id: String,
        document: Document,
    },
    #[serde(rename = "print.status")] PrintStatus {
        #[serde(rename = "jobId")] job_id: String,
    },
    #[serde(rename = "queue.list")] QueueList,
    #[serde(rename = "queue.cancel")] QueueCancel {
        #[serde(rename = "jobId")] job_id: String,
    },
    #[serde(rename = "queue.clear")] QueueClear,
    #[serde(rename = "discover.network")] DiscoverNetwork,
    #[serde(rename = "printers.installed")] PrintersInstalled,
    #[serde(rename = "printer.save")] PrinterSave {
        printer: crate::printers::Printer,
    },
    #[serde(rename = "agent.shutdown")] Shutdown,
}
pub fn parse(text: &str) -> Result<Request> {
    if text.len() > MAX_MESSAGE {
        return Err(AgentError::new("INVALID_PAYLOAD", "Message too large"));
    }
    // Flatten and deny_unknown_fields are not composable in serde. Validate envelope keys separately.
    let value: serde_json::Value = serde_json::from_str(text)?;
    let obj = value
        .as_object()
        .ok_or_else(|| AgentError::new("INVALID_PAYLOAD", "Expected object"))?;
    let version = obj.get("version").and_then(|v| v.as_u64());
    if version != Some(VERSION as u64) {
        return Err(AgentError::new("PROTOCOL_VERSION", "Only version 1 is supported"));
    }
    let id = obj
        .get("requestId")
        .and_then(|v| v.as_str())
        .filter(|s| valid_id(s))
        .ok_or_else(|| AgentError::new("INVALID_PAYLOAD", "Invalid requestId"))?;
    let mut body = obj.clone();
    body.remove("version");
    body.remove("requestId");
    let command: Command = serde_json::from_value(body.into())?;
    // Serde's internally tagged unit variants can ignore extra fields even with
    // deny_unknown_fields. Enforce the complete envelope allowlist explicitly
    // for every command, including zero-argument commands such as ping.
    let command_fields: &[&str] = match &command {
        Command::Hello | Command::Ping | Command::AgentStatus |
        Command::PrintersList | Command::QueueList | Command::QueueClear |
        Command::Shutdown | Command::DiscoverNetwork | Command::PrintersInstalled => &[],
        Command::Authenticate { .. } => &["proof"],
        Command::PrinterGet { .. } => &["printerId"],
        Command::PrinterSave { .. } => &["printer"],
        Command::PrinterTest { .. } => &["printerId", "jobId"],
        Command::Print { .. } => &["printerId", "jobId", "document"],
        Command::PrintStatus { .. } | Command::QueueCancel { .. } => &["jobId"],
    };
    if obj.keys().any(|key| {
        !["version", "requestId", "type"].contains(&key.as_str()) &&
            !command_fields.contains(&key.as_str())
    }) {
        return Err(AgentError::new("INVALID_PAYLOAD", "Unknown request field"));
    }
    match &command {
        Command::Print { job_id, printer_id, document } => {
            ids(&[job_id, printer_id])?;
            document.validate()?;
        }
        Command::PrinterTest { job_id, printer_id } => ids(&[job_id, printer_id])?,
        Command::PrinterGet { printer_id } => ids(&[printer_id])?,
        Command::PrintStatus { job_id } | Command::QueueCancel { job_id } => ids(&[job_id])?,
        Command::Authenticate { proof } if proof.len() > 128 => {
            return Err(AgentError::new("AUTH_FAILED", "Invalid proof"));
        }
        _ => (),
    }
    Ok(Request { version: VERSION, request_id: id.to_owned(), command })
}
fn ids(ids: &[&String]) -> Result<()> {
    if ids.iter().all(|s| valid_id(s)) {
        Ok(())
    } else {
        Err(AgentError::new("INVALID_JOB", "Invalid identifier"))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_versions_and_unknown_fields() {
        assert!(parse(r#"{"version":2,"requestId":"x","type":"ping"}"#).is_err());
        assert!(parse(r#"{"version":1,"requestId":"x","type":"ping","host":"1.2.3.4"}"#).is_err());
        assert!(parse(r#"{"version":1,"requestId":"x","type":"ping"}"#).is_ok());
    }
    #[test]
    fn all_commands_reject_unexpected_envelope_fields() {
        use serde_json::json;
        let commands = [
            json!({"type":"hello"}),
            json!({"type":"authenticate","proof":"signature"}),
            json!({"type":"ping"}),
            json!({"type":"agent.status"}),
            json!({"type":"printers.list"}),
            json!({"type":"printer.get","printerId":"p1"}),
            json!({"type":"printer.test","printerId":"p1","jobId":"test:1"}),
            json!({"type":"print","printerId":"p1","jobId":"order:1",
                "document":{"type":"receipt","lines":["test"]}}),
            json!({"type":"print.status","jobId":"order:1"}),
            json!({"type":"queue.list"}),
            json!({"type":"queue.cancel","jobId":"order:1"}),
            json!({"type":"queue.clear"}),
            json!({"type":"discover.network"}),
            json!({"type":"printers.installed"}),
            json!({"type":"agent.shutdown"}),
        ];
        for mut command in commands {
            command["version"] = json!(1);
            command["requestId"] = json!("r1");
            assert!(parse(&command.to_string()).is_ok(), "Valid command: {command}");
            for (field, value) in [
                ("host", json!("1.2.3.4")),
                ("unexpected", json!(null)),
                ("payload", json!({"raw": [27, 64]})),
            ] {
                let mut invalid = command.clone();
                invalid[field] = value;
                let error = parse(&invalid.to_string()).expect_err("Unknown field accepted");
                assert_eq!(error.code, "INVALID_PAYLOAD", "Command: {invalid}");
            }
        }
    }

    #[test]
    fn rejects_unknown_fields_inside_documents() {
        use serde_json::json;
        let mut request = json!({"version":1,"requestId":"r1","type":"print",
            "printerId":"p1","jobId":"order:1",
            "document":{"type":"receipt","lines":["test"],"raw":[27,64]}});
        assert!(parse(&request.to_string()).is_err());
        request["document"] = json!({"type":"invoice","data":{
            "storeName":"Store","orderNumber":"1","items":[
                {"name":"Item","quantity":1,"unitPrice":100,"unknown":true}
            ],"total":100
        }});
        assert!(parse(&request.to_string()).is_err());
    }

    #[test]
    fn invoice_optional_fields_are_accepted_and_validated() {
        use serde_json::json;
        let request = |data: serde_json::Value| {
            json!({"version":1,"requestId":"r1","type":"print","printerId":"p1",
                "jobId":"order:1","document":{"type":"invoice","data":data}}).to_string()
        };
        // Minimal invoice stays valid (backwards compatible).
        let minimal = json!({"storeName":"کافه","orderNumber":"1","items":[
            {"name":"چای","quantity":1,"unitPrice":100}],"total":100});
        assert!(parse(&request(minimal.clone())).is_ok());
        // Full invoice with the app template fields.
        let mut full = minimal.clone();
        for (key, value) in [
            ("title", json!("فاکتور فروش")),
            ("address", json!("زنجان، میدان کوه نورد")),
            ("phone", json!("09120000000")),
            ("date", json!("۱۴۰۵/۰۷/۱۲ ۲۱:۴۷")),
            ("status", json!("تکمیل‌شده")),
            ("orderType", json!("حضوری")),
            ("table", json!("۳")),
            ("note", json!("بدون شکر")),
            ("currency", json!("تومان")),
            ("subtotal", json!(100)),
        ] {
            full[key] = value;
        }
        assert!(parse(&request(full)).is_ok());
        // Limits are enforced on the optional fields too.
        let mut long = minimal.clone();
        long["currency"] = json!("x".repeat(33));
        assert!(parse(&request(long)).is_err());
        let mut subtotal = minimal;
        subtotal["subtotal"] = json!(9_000_000_000_001u64);
        assert!(parse(&request(subtotal)).is_err());
    }

    #[test]
    fn required_command_fields_are_still_enforced() {
        for command in ["authenticate", "printer.get", "printer.test", "print",
            "print.status", "queue.cancel"] {
            let request = serde_json::json!({"version":1,"requestId":"r1","type":command});
            assert!(parse(&request.to_string()).is_err(), "Command: {command}");
        }
    }

    #[test]
    fn page_documents_are_the_front_end_page_only() {
        use serde_json::json;
        let request = |document: serde_json::Value| {
            json!({"version":1,"requestId":"r1","type":"print","printerId":"p1",
                "jobId":"order:1:page","document":document}).to_string()
        };
        // The PNG the PWA rendered (width must equal the printer profile later, not here).
        assert!(
            parse(
                &request(
                    json!({"type":"page","png":"iVBORw0KGgo=","html":"<div style=\"direction:rtl\">فاکتور</div>"})
                )
            )
            .is_ok()
        );
        // Markup alone is accepted for the Legacy agent's fallback renderer.
        assert!(parse(&request(json!({"type":"page","html":"<p>hi</p>"}))).is_ok());
        // Empty page, script/frame/remote resource markup and unknown fields are refused.
        assert!(parse(&request(json!({"type":"page"}))).is_err());
        for html in [
            "<script>alert(1)</script>",
            "<iframe src='x'>",
            "<img src=javascript:alert(1)>",
            "<link rel=stylesheet href=https://x/y.css>",
            "<meta http-equiv=refresh>",
            "<object data=x>",
        ] {
            assert!(
                parse(&request(json!({"type":"page","html":html}))).is_err(),
                "Markup must not be able to run code or fetch resources: {html}"
            );
        }
        assert!(parse(&request(json!({"type":"page","html":"<p>x</p>","raw":[27,64]}))).is_err());
        let oversized = json!({"type":"page","png":"A".repeat(MAX_PAGE_PNG + 1)});
        assert!(parse(&request(oversized)).is_err());
    }

    #[test]
    fn raw_escpos_documents_are_transported_verbatim() {
        use serde_json::json;
        let request = |document: serde_json::Value| {
            json!({"version":1,"requestId":"r1","type":"print","printerId":"p1",
                "jobId":"order:1:raw","document":document}).to_string()
        };
        // Inline commands survive parsing byte for byte.
        let parsed = parse(
            &request(json!({"type":"escpos","commands":[27,64,29,86,0]})),
        )
        .expect("raw document parses");
        let Command::Print { document, .. } = parsed.command else {
            panic!("expected a print command");
        };
        assert_eq!(document.escpos_bytes().unwrap(), vec![27, 64, 29, 86, 0]);
        assert_eq!(document.kind(), "escpos");
        // `commands` come first, then the decoded `data`, and nothing is added or removed.
        let parsed = parse(
            &request(json!({"type":"escpos","commands":[27,64],"data":"G0A="})),
        )
        .unwrap();
        let Command::Print { document, .. } = parsed.command else {
            panic!("expected a print command");
        };
        assert_eq!(document.escpos_bytes().unwrap(), vec![27, 64, 27, 64]);
        // Empty, non-base64, unknown-field and unrecognized payloads are refused up front.
        assert_eq!(
            parse(&request(json!({"type":"escpos"}))).unwrap_err().code,
            "RAW_ESC_POS_INVALID"
        );
        assert_eq!(
            parse(&request(json!({"type":"escpos","data":"not base64 at all!!"})))
                .unwrap_err()
                .code,
            "RAW_ESC_POS_INVALID"
        );
        assert_eq!(
            parse(&request(json!({"type":"escpos","commands":[65,66,67]})))
                .unwrap_err()
                .code,
            "RAW_ESC_POS_INVALID"
        );
        assert!(parse(&request(json!({"type":"escpos","commands":[27,64],"drawer":true}))).is_err());
        // The decoded document is capped at 1 MiB even though base64 travels on the wire.
        let oversized_bytes = vec![0u8; MAX_ESCPOS + 1];
        let too_large = json!({
            "type":"escpos",
            "data":base64::engine::general_purpose::STANDARD.encode(oversized_bytes)
        });
        assert_eq!(
            parse(&request(too_large)).unwrap_err().code,
            "RAW_PAYLOAD_TOO_LARGE"
        );
    }

    #[test]
    fn rejects_commands_and_control_characters() {
        assert!(parse(r#"{"version":1,"requestId":"x","type":"exec"}"#).is_err());
        assert!(!text_ok("\u{1b}@", 10));
        assert!(!valid_id("../../file"));
    }
}
