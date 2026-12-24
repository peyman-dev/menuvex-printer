#include "core.hpp"
#include "html.hpp"
#include <algorithm>
#include <chrono>
#include <set>
#include <stdexcept>
namespace mv {
Json Error::json() const {
    return {
        {"code", code}, {"message", what()}, {"retryable", retryable}, {"uncertain", uncertain}};
}
Error unknown() {
    return {"PRINT_OUTCOME_UNKNOWN",
            "Data may have reached the printer. Inspect the paper (and the Windows print queue for "
            "spooler printers) before reprinting.",
            false, true};
}
// Progress stages reported by the isolated spooler child (see platform.cpp). Stage 4 is the
// ambiguity boundary: it is written *before* the first WritePrinter call, so anything at or
// after it may have reached the spooler. Stage 2/3 failures happen before a single byte is
// handed over and must never be reported as an unknown outcome.
static constexpr int SubmittedStage = 4;
SpoolReport spool_report_parse(const std::string &text) {
    SpoolReport report;
    std::size_t pos = 0;
    while (pos < text.size()) {
        auto end = text.find('\n', pos);
        if (end == std::string::npos)
            end = text.size();
        auto line = text.substr(pos, end - pos);
        pos = end + 1;
        auto eq = line.find('=');
        if (eq == std::string::npos || eq > 8)
            continue;
        long long value = 0;
        bool digits = eq + 1 < line.size();
        for (std::size_t i = eq + 1; i < line.size() && digits; ++i) {
            if (line[i] < '0' || line[i] > '9')
                digits = false;
            else
                value = std::min<long long>(100000000, value * 10 + (line[i] - '0'));
        }
        if (!digits)
            continue;
        auto key = line.substr(0, eq);
        if (key == "stage")
            report.stage = static_cast<int>(value);
        else if (key == "win32")
            report.win32 = static_cast<int>(value);
    }
    return report;
}
Error spool_failure(int exit_code, const SpoolReport &report, bool timed_out) {
    const std::string detail =
        report.win32 ? " Windows error " + std::to_string(report.win32) + "." : std::string{};
    if (timed_out)
        return report.stage >= SubmittedStage
                   ? Error{"PRINT_OUTCOME_UNKNOWN",
                           "The isolated print worker was stopped after data was handed to the "
                           "Windows spooler. Inspect paper and the Windows print queue before "
                           "reprinting." + detail,
                           false, true}
                   : Error{"SPOOLER_TIMEOUT",
                           "The Windows spooler did not accept the job in time; nothing was "
                           "submitted, so an automatic retry is safe." +
                               detail,
                           true, false};
    switch (exit_code) {
    case 10:
        return Error{"PRINTER_OFFLINE",
                     "Cannot open the Windows print queue. Check the exact queue name, the Print "
                     "Spooler service and the printer's power/cable." +
                         detail,
                     true, false};
    case 11:
        return Error{"SPOOLER_ERROR",
                     "The isolated print worker could not read its payload; nothing was "
                     "submitted." +
                         detail,
                     true, false};
    case 20:
        return report.stage >= SubmittedStage
                   ? unknown()
                   : Error{"SPOOLER_REJECTED",
                           "The Windows print queue rejected the RAW job before any data was "
                           "sent, so nothing was printed. The installed driver usually cannot "
                           "pass ESC/POS bytes unchanged (XPS/host-based), or the queue is "
                           "paused/offline. Install a RAW/ESC-POS capable driver or use the LAN "
                           "IP:9100 connection, then retry." +
                               detail,
                           true, false};
    case 30:
        return report.stage >= SubmittedStage
                   ? unknown()
                   : Error{"SPOOLER_ERROR",
                           "The isolated print worker failed before submitting data." + detail,
                           true, false};
    default:
        return report.stage >= SubmittedStage ? unknown()
                                              : Error{"SPOOLER_ERROR",
                                                      "The isolated print worker ended "
                                                      "unexpectedly before submitting data." +
                                                          detail,
                                                      true, false};
    }
}
static void require(bool ok, const char *message) {
    if (!ok)
        throw Error("INVALID_PAYLOAD", message);
}
bool valid_id(const std::string &s) {
    return !s.empty() && s.size() <= 128 && std::all_of(s.begin(), s.end(), [](unsigned char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
               c == '-' || c == '_' || c == ':' || c == '.';
    });
}
// Literal RFC1918 unicast IPv4 only (no DNS, loopback, link-local, multicast or public), matching
// the modern Agent's network rules. Rejects leading zeros so the value round-trips through
// InetPtonA on the transport side.
static bool private_ipv4(const std::string &s) {
    int octets[4];
    int count = 0;
    std::size_t i = 0;
    while (i < s.size()) {
        std::size_t start = i;
        int value = 0;
        while (i < s.size() && s[i] >= '0' && s[i] <= '9') {
            value = value * 10 + (s[i] - '0');
            if (value > 255)
                return false;
            ++i;
        }
        std::size_t len = i - start;
        if (len == 0 || len > 3 || (len > 1 && s[start] == '0'))
            return false;
        if (count >= 4)
            return false;
        octets[count++] = value;
        if (i < s.size()) {
            if (s[i] != '.')
                return false;
            ++i;
        }
    }
    if (count != 4)
        return false;
    bool private_range = octets[0] == 10 ||
                         (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) ||
                         (octets[0] == 192 && octets[1] == 168);
    return private_range && octets[3] != 0 && octets[3] != 255;
}
void fields(const Json &j, std::initializer_list<const char *> required,
            std::initializer_list<const char *> optional) {
    require(j.is_object(), "Expected an object");
    std::set<std::string> allowed;
    for (auto k : required) {
        require(j.contains(k), "Missing required field");
        allowed.insert(k);
    }
    for (auto k : optional)
        allowed.insert(k);
    for (auto it = j.begin(); it != j.end(); ++it)
        require(allowed.count(it.key()) != 0, "Unknown field");
}
static bool text(const Json &j, std::size_t max) {
    if (!j.is_string())
        return false;
    const auto &s = j.get_ref<const std::string &>();
    if (s.size() > max)
        return false;
    for (std::size_t i = 0; i < s.size(); ++i) {
        auto c = static_cast<unsigned char>(s[i]);
        if ((c < 32 && c != 10) || c == 127)
            return false;
        if (c == 0xc2 && i + 1 < s.size()) {
            auto n = static_cast<unsigned char>(s[i + 1]);
            if (n >= 0x80 && n <= 0x9f)
                return false;
        }
    }
    return true;
}
// Decode standard base64. The browser sends the page image inside the JSON document, so it has to
// be validated here rather than trusted.
static std::vector<unsigned char> decode64(const std::string &in) {
    auto value = [](char c) -> int {
        if (c >= 'A' && c <= 'Z')
            return c - 'A';
        if (c >= 'a' && c <= 'z')
            return c - 'a' + 26;
        if (c >= '0' && c <= '9')
            return c - '0' + 52;
        if (c == '+' || c == '-')
            return 62;
        if (c == '/' || c == '_')
            return 63;
        return -1;
    };
    std::vector<unsigned char> out;
    out.reserve(in.size() / 4 * 3);
    int buffer = 0, bits = 0;
    bool padding = false;
    for (char c : in) {
        if (c == '\n' || c == '\r' || c == ' ' || c == '\t')
            continue;
        if (c == '=') {
            padding = true;
            continue;
        }
        if (padding)
            throw std::runtime_error("Invalid base64");
        int v = value(c);
        if (v < 0)
            throw std::runtime_error("Invalid base64");
        buffer = (buffer << 6) | v;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push_back(static_cast<unsigned char>((buffer >> bits) & 0xff));
        }
    }
    return out;
}
static bool number(const Json &j, std::int64_t min, std::int64_t max) {
    if (j.is_number_unsigned())
        return j.get<std::uint64_t>() <= static_cast<std::uint64_t>(max) &&
               j.get<std::uint64_t>() >= static_cast<std::uint64_t>(min);
    return j.is_number_integer() && j.get<std::int64_t>() >= min && j.get<std::int64_t>() <= max;
}
void document(const Json &j) {
    require(j.is_object() && j.contains("type") && j["type"].is_string(), "Invalid document");
    if (j["type"] == "receipt") {
        fields(j, {"type", "lines"});
        require(j["lines"].is_array() && !j["lines"].empty() && j["lines"].size() <= 100,
                "Invalid receipt lines");
        for (const auto &l : j["lines"])
            require(text(l, 500), "Invalid receipt text");
    } else if (j["type"] == "invoice") {
        fields(j, {"type", "data"});
        const auto &d = j["data"];
        fields(d, {"storeName", "orderNumber", "items", "total"},
               {"footer", "title", "address", "phone", "date", "status", "orderType", "table",
                "note", "currency", "subtotal"});
        require(text(d["storeName"], 300) && text(d["orderNumber"], 128) &&
                    (!d.contains("footer") || text(d["footer"], 1000)),
                "Invalid invoice text");
        // Optional app-template fields; printed only when supplied, never invented locally.
        const std::pair<const char *, std::size_t> optional_text[] = {
            {"title", 128},     {"address", 500}, {"phone", 64}, {"date", 64},     {"status", 128},
            {"orderType", 128}, {"table", 64},    {"note", 500}, {"currency", 32},
        };
        for (const auto &[key, limit] : optional_text)
            require(!d.contains(key) || text(d[key], limit), "Invalid invoice text");
        require(number(d["total"], 0, 9000000000000LL), "Invalid total");
        require(!d.contains("subtotal") || number(d["subtotal"], 0, 9000000000000LL),
                "Invalid subtotal");
        require(d["items"].is_array() && !d["items"].empty() && d["items"].size() <= 100,
                "Invalid invoice items");
        for (const auto &i : d["items"]) {
            fields(i, {"name", "quantity", "unitPrice"});
            require(text(i["name"], 300) && !i["name"].get_ref<const std::string &>().empty() &&
                        number(i["quantity"], 1, 9999) && number(i["unitPrice"], 0, 900000000),
                    "Invalid item");
        }
    } else if (j["type"] == "page") {
        // The front end sends the finished page it shows on screen: `png` is a PNG of that page at
        // the printer's dot width, `html` is the same page as markup for a PC whose image decoder
        // is unavailable. The legacy agent never re-designs a receipt of its own for this document.
        fields(j, {"type"}, {"png", "html"});
        require(!j.contains("png") || text(j["png"], 8 * 1024 * 1024), "Invalid page image");
        require(!j.contains("html") || text(j["html"], 1024 * 1024), "Invalid page markup");
        const bool has_png = j.contains("png") && !j["png"].get<std::string>().empty();
        const bool has_html = j.contains("html") && !j["html"].get<std::string>().empty();
        require(has_png || has_html, "A page document needs an image or markup");
        if (has_html) {
            // Markup is laid out by the installed HTML engine on this PC: it may reference the
            // printer it is printed on, but it must not run code or fetch anything from the network.
            const auto &html = j["html"].get_ref<const std::string &>();
            std::string lower;
            lower.reserve(html.size());
            for (char c : html)
                lower.push_back(static_cast<char>((c >= 'A' && c <= 'Z') ? c + 32 : c));
            for (const char *forbidden : {"<script", "javascript:", "vbscript:", "<iframe",
                                          "<frame", "<object", "<embed", "<applet", "<link",
                                          "<meta", "-moz-binding", "expression("}) {
                require(lower.find(forbidden) == std::string::npos,
                        "Page markup may not contain scripts or external resources");
            }
        }
    } else if (j["type"] == "escpos") {
        // The website's own ESC/POS bytes, transported verbatim (docs/protocol.md). This is the
        // document a MenuVex site already sends to a LAN printer: the same bytes must reach a USB
        // printer through the Windows RAW queue, not a receipt the agent designed itself.
        fields(j, {"type"}, {"commands", "data"});
        require(j.contains("commands") || j.contains("data"),
                "A raw document needs commands or data");
        if (j.contains("commands")) {
            require(j["commands"].is_array() && j["commands"].size() <= 16 * 1024,
                    "Invalid raw command list");
            for (const auto &b : j["commands"])
                require(number(b, 0, 255), "Raw commands must be bytes");
        }
        require(!j.contains("data") || text(j["data"], 1398104), "Invalid raw document data");
        // Bounds, base64 and the printer-command signature are checked here, so an unusable payload
        // fails the job with a specific code instead of being queued and then silently dropped.
        escpos_bytes(j);
    } else
        throw Error("INVALID_JOB", "Unsupported document type");
}
bool website_document(const Json &j) {
    return j.is_object() && j.contains("type") && j["type"].is_string() &&
           (j["type"] == "page" || j["type"] == "escpos");
}
static std::vector<unsigned char> raw_bytes(const Json &doc) {
    if (!doc.is_object() || !doc.contains("type") || doc["type"] != "escpos")
        throw Error("INVALID_JOB", "Not a raw ESC/POS document");
    std::vector<unsigned char> bytes;
    if (doc.contains("commands"))
        for (const auto &b : doc["commands"])
            bytes.push_back(static_cast<unsigned char>(b.get<int>()));
    if (doc.contains("data") && !doc["data"].get<std::string>().empty()) {
        try {
            auto decoded = decode64(doc["data"].get<std::string>());
            bytes.insert(bytes.end(), decoded.begin(), decoded.end());
        } catch (const std::runtime_error &) {
            throw Error("RAW_ESC_POS_INVALID", "Raw ESC/POS payload is not valid base64", false,
                        false);
        }
    }
    if (bytes.empty())
        throw Error("RAW_ESC_POS_INVALID", "Raw ESC/POS document carries no bytes", false, false);
    if (bytes.size() > 1024 * 1024)
        throw Error("RAW_PAYLOAD_TOO_LARGE", "Raw ESC/POS document exceeds the 1 MiB limit", false,
                    false);
    // Only a recognizable printer program is transported: arbitrary binary is refused rather than
    // handed to the spooler, where a mis-set driver could interpret it as a document.
    static const std::vector<std::vector<unsigned char>> signatures = {
        {0x1b, 0x40}, {0x1b, 0x21}, {0x1b, 0x61}, {0x1b, 0x45}, {0x1b, 0x4d}, {0x1b, 0x2d},
        {0x1b, 0x64}, {0x1b, 0x74}, {0x1d, 0x21}, {0x1d, 0x28}, {0x1d, 0x48}, {0x1d, 0x56},
        {0x1d, 0x68}, {0x1d, 0x77}, {0x1d, 0x76, 0x30}, {0x1c, 0x26}, {0x1c, 0x43}, {0x10, 0x04}};
    bool known = false;
    for (const auto &s : signatures)
        if (bytes.size() >= s.size() && std::equal(s.begin(), s.end(), bytes.begin()))
            known = true;
    if (!known)
        throw Error("RAW_ESC_POS_INVALID",
                    "Raw ESC/POS document does not start with a recognized printer command", false,
                    false);
    return bytes;
}
std::vector<unsigned char> escpos_bytes(const Json &doc) {
    // `raw_bytes` re-checks the shape so a document read back from the queue is never trusted.
    fields(doc, {"type"}, {"commands", "data"});
    return raw_bytes(doc);
}
SourceRaster source(const Json &doc) {
    document(doc);
    if (doc["type"] != "page")
        throw Error("INVALID_JOB", "Only a page document carries a rendered page");
    SourceRaster out;
    if (doc.contains("png") && !doc["png"].get<std::string>().empty()) {
        try {
            out.png = decode64(doc["png"].get<std::string>());
        } catch (const std::runtime_error &) {
            throw Error("INVALID_JOB", "The page image is not valid base64");
        }
        if (out.png.size() < 8)
            throw Error("INVALID_JOB", "The page image is empty");
    }
    if (doc.contains("html"))
        out.html = doc["html"].get<std::string>();
    return out;
}
Json parse_request(const std::string &raw) {
    // A page document carries the finished receipt image (base64 PNG) and its HTML copy, so the
    // message bound is larger than the semantic-document one. The document itself is bounded by
    // `document()`.
    require(raw.size() <= 12 * 1024 * 1024, "Message too large");
    try {
        // Refuse duplicate keys as well as unknown keys, rather than accepting last-wins JSON.
        std::vector<std::set<std::string>> keys;
        Json j = Json::parse(raw, [&](int depth, Json::parse_event_t event, Json &value) {
            require(depth <= 32, "JSON nesting too deep");
            if (event == Json::parse_event_t::object_start)
                keys.emplace_back();
            if (event == Json::parse_event_t::key)
                require(keys.back().insert(value.get<std::string>()).second, "Duplicate field");
            if (event == Json::parse_event_t::object_end)
                keys.pop_back();
            return true;
        });
        require(j.is_object(), "Expected request object");
        if (!j.contains("version") || !number(j["version"], 1, 1))
            throw Error("PROTOCOL_VERSION", "Only version 1 is supported");
        require(j.contains("requestId") && j["requestId"].is_string() && valid_id(j["requestId"]),
                "Invalid requestId");
        require(j.contains("type") && j["type"].is_string(), "Missing command");
        auto type = j["type"].get<std::string>();
        if (type == "hello" || type == "ping" || type == "agent.status" ||
            type == "printers.list" || type == "queue.list" || type == "queue.clear" ||
            type == "agent.shutdown" || type == "discover.network" || type == "printers.installed")
            fields(j, {"version", "requestId", "type"});
        else if (type == "authenticate") {
            fields(j, {"version", "requestId", "type", "proof"});
            require(text(j["proof"], 128), "Invalid proof");
        } else if (type == "printer.get")
            fields(j, {"version", "requestId", "type", "printerId"});
        else if (type == "printer.test")
            fields(j, {"version", "requestId", "type", "printerId", "jobId"});
        else if (type == "print") {
            fields(j, {"version", "requestId", "type", "printerId", "jobId", "document"});
            document(j["document"]);
        } else if (type == "print.status" || type == "queue.cancel")
            fields(j, {"version", "requestId", "type", "jobId"});
        else if (type == "printer.save")
            fields(j, {"version", "requestId", "type", "printer"});
        else
            throw Error("INVALID_PAYLOAD", "Unknown command");
        for (auto k : {"printerId", "jobId"})
            if (j.contains(k))
                require(j[k].is_string() && valid_id(j[k]), "Invalid identifier");
        return j;
    } catch (const Json::exception &) {
        throw Error("INVALID_PAYLOAD", "Invalid JSON payload");
    }
}
Json legacy_printer_info(const Json &printer) {
    Json result = printer;
    bool raw_passthrough = false;
    if (printer.is_object() && printer.contains("connection") &&
        printer["connection"].is_object()) {
        const auto &connection = printer["connection"];
        raw_passthrough = connection.contains("type") && connection["type"].is_string() &&
                          connection["type"] == "spooler";
    }
    // This response-only signal lets the MenuVex website use its own ESC/POS output on USB queues.
    // Never persist a caller-supplied value: the Legacy transport itself determines this capability.
    result["rawPassthrough"] = raw_passthrough;
    return result;
}
Json default_config() {
    return {{"port", 8765},
            {"maxAttempts", 3},
            {"autostart", true},
            {"printers", Json::array()},
            {"routes", Json::array()}};
}
void validate_config(const Json &c) {
    fields(c, {"port", "maxAttempts", "autostart", "printers", "routes"});
    require(number(c["port"], 1024, 65535) && number(c["maxAttempts"], 1, 5) &&
                c["autostart"].is_boolean(),
            "Invalid settings");
    require(c["printers"].is_array() && c["printers"].size() <= 16 && c["routes"].is_array() &&
                c["routes"].size() <= 16,
            "Too many printers/routes");
    std::set<std::string> ids, roles;
    for (const auto &p : c["printers"]) {
        fields(p, {"id", "name", "connection", "paperMm", "widthDots", "copies", "cut",
                   "fontFamily", "fontSize"});
        require(p["id"].is_string() && valid_id(p["id"]) && ids.insert(p["id"]).second,
                "Invalid/duplicate printer ID");
        require(text(p["name"], 128) && !p["name"].get_ref<const std::string &>().empty(),
                "Invalid name");
        // Legacy supports installed Windows spooler queues and direct LAN TCP/9100, but not
        // invented USB VID/PID records.
        const auto &conn = p["connection"];
        require(conn.is_object() && conn.contains("type") && conn["type"].is_string(),
                "Invalid connection");
        auto ctype = conn["type"].get<std::string>();
        if (ctype == "spooler") {
            fields(conn, {"type", "queueName"});
            require(text(conn["queueName"], 512) &&
                        !conn["queueName"].get_ref<const std::string &>().empty(),
                    "Invalid spooler queue");
        } else if (ctype == "network") {
            fields(conn, {"type", "host", "port"});
            require(conn["host"].is_string() && private_ipv4(conn["host"].get<std::string>()),
                    "Use a literal private IPv4 address (e.g. 192.168.1.50)");
            require(number(conn["port"], 1, 65535), "Invalid LAN port (1-65535)");
        } else {
            throw Error("INVALID_CONFIG", "Connection type must be spooler or network");
        }
        require(number(p["paperMm"], 58, 80) && (p["paperMm"] == 58 || p["paperMm"] == 80) &&
                    number(p["widthDots"], 128, 832) && p["widthDots"].get<int>() % 8 == 0,
                "Invalid paper profile");
        require(number(p["copies"], 1, 3) && p["cut"].is_boolean() &&
                    number(p["fontSize"], 12, 48) && p["fontFamily"] == "Noto Sans Arabic",
                "Invalid print profile");
    }
    for (const auto &r : c["routes"]) {
        fields(r, {"role", "printerId", "autoPrint"});
        require(r["role"].is_string() && valid_id(r["role"]) && roles.insert(r["role"]).second &&
                    r["printerId"].is_string() && ids.count(r["printerId"]) &&
                    r["autoPrint"].is_boolean(),
                "Invalid route");
    }
}
Json upsert_printer(const Json &config, const Json &printer) {
    // Validate the single profile through the shared config validator first.
    Json probe = config;
    probe["printers"] = Json::array({printer});
    probe["routes"] = Json::array();
    validate_config(probe);
    Json next = config;
    if (!next.contains("printers") || !next["printers"].is_array())
        next["printers"] = Json::array();
    const std::string id = printer.at("id").get<std::string>();
    bool replaced = false;
    for (auto &p : next["printers"]) {
        if (p.is_object() && p.value("id", std::string()) == id) {
            p = printer;
            replaced = true;
            break;
        }
    }
    if (!replaced) {
        if (next["printers"].size() >= 16)
            throw Error("INVALID_CONFIG", "Too many printers", false);
        next["printers"].push_back(printer);
    }
    validate_config(next);
    return next;
}
// Thousands separators for readability only; the value itself is never converted.
static std::string group(std::int64_t value) {
    std::string digits = std::to_string(value);
    bool negative = !digits.empty() && digits.front() == '-';
    if (negative)
        digits.erase(digits.begin());
    std::string out;
    for (std::size_t i = 0; i < digits.size(); ++i) {
        if (i > 0 && (digits.size() - i) % 3 == 0)
            out.push_back(',');
        out.push_back(digits[i]);
    }
    return negative ? "-" + out : out;
}
std::vector<std::string> lines(const Json &doc) {
    document(doc);
    if (doc["type"] == "receipt")
        return doc["lines"].get<std::vector<std::string>>();
    if (doc["type"] == "page")
        throw Error("INVALID_JOB", "A page document is printed from its image, not from text");
    if (doc["type"] == "escpos")
        throw Error("INVALID_JOB", "A raw ESC/POS document is printed from its bytes, not from text");
    const auto &d = doc["data"];
    // App-template projection (docs/escpos.md): optional fields print only when supplied and
    // the agent never invents business data (no local currency word or subtotal). Persian
    // lines hang on the right margin, number-only lines on the left margin; a run of dashes
    // becomes a solid separator rule in the renderer.
    const std::string currency = d.value("currency", std::string{});
    auto amount = [&](std::int64_t value) {
        return currency.empty() ? group(value) : group(value) + " " + currency;
    };
    std::vector<std::string> out = {d["storeName"]};
    if (d.contains("address") && !d["address"].get<std::string>().empty())
        out.push_back(d["address"]);
    if (d.contains("phone") && !d["phone"].get<std::string>().empty())
        out.push_back(std::string(u8"تلفن: ") + d["phone"].get<std::string>());
    out.push_back(std::string(16, '-'));
    std::string title = d.value("title", std::string{});
    if (title.empty())
        title = u8"فاکتور فروش";
    out.push_back(title + u8" | فیش " + d["orderNumber"].get<std::string>());
    out.push_back(std::string(16, '-'));
    const std::pair<const char *, const char *> details[] = {{"date", u8"تاریخ: "},
                                                             {"status", u8"وضعیت: "},
                                                             {"orderType", u8"نوع سفارش: "},
                                                             {"table", u8"میز: "}};
    for (const auto &[key, label] : details)
        if (d.contains(key) && !d[key].get<std::string>().empty())
            out.push_back(label + d[key].get<std::string>());
    out.push_back(std::string(16, '-'));
    for (const auto &i : d["items"]) {
        out.push_back(i["name"]);
        out.push_back(
            group(i["quantity"].get<std::int64_t>()) + u8" × " +
            group(i["unitPrice"].get<std::int64_t>()) + u8" = " +
            group(i["quantity"].get<std::int64_t>() * i["unitPrice"].get<std::int64_t>()));
    }
    out.push_back(std::string(16, '-'));
    out.push_back(std::string(u8"تعداد اقلام: ") + std::to_string(d["items"].size()));
    if (d.contains("subtotal"))
        out.push_back(std::string(u8"جمع اقلام: ") + amount(d["subtotal"].get<std::int64_t>()));
    out.push_back(std::string(u8"مبلغ قابل پرداخت: ") + amount(d["total"].get<std::int64_t>()));
    if (d.contains("note") && !d["note"].get<std::string>().empty())
        out.push_back(std::string(u8"یادداشت: ") + d["note"].get<std::string>());
    out.push_back(d.value("footer", std::string{}));
    out.push_back("POWERED BY MENUVEX.IR");
    return out;
}
std::vector<unsigned char> raster(unsigned width, unsigned height,
                                  const std::vector<unsigned char> &bits, bool cut) {
    require(width >= 128 && width <= 832 && width % 8 == 0 && height > 0 && height <= 4096 &&
                bits.size() == (width / 8) * height,
            "Invalid raster");
    std::vector<unsigned char> out = {27, 64};
    unsigned stride = width / 8;
    for (unsigned row = 0; row < height; row += 128) {
        unsigned h = std::min(128u, height - row);
        out.insert(out.end(), {29, 118, 48, 0, static_cast<unsigned char>(stride), 0,
                               static_cast<unsigned char>(h), 0});
        out.insert(out.end(), bits.begin() + row * stride, bits.begin() + (row + h) * stride);
    }
    out.insert(out.end(), {27, 100, 3});
    if (cut)
        out.insert(out.end(), {29, 86, 0});
    return out;
}
std::int64_t now() {
    return std::chrono::duration_cast<std::chrono::seconds>(
               std::chrono::system_clock::now().time_since_epoch())
        .count();
}
int backoff(int attempt) { return std::min(60, 1 << std::min(std::max(0, attempt), 6)); }
struct Statement {
    sqlite3_stmt *s = nullptr;
    Statement(sqlite3 *db, const char *sql) {
        if (sqlite3_prepare_v2(db, sql, -1, &s, nullptr) != SQLITE_OK)
            throw Error("QUEUE_ERROR", "Unable to prepare database operation");
    }
    ~Statement() { sqlite3_finalize(s); }
    void bind(int i, const std::string &v) {
        if (sqlite3_bind_text(s, i, v.c_str(), static_cast<int>(v.size()), SQLITE_TRANSIENT) !=
            SQLITE_OK)
            throw Error("QUEUE_ERROR", "Unable to bind value");
    }
    void bind(int i, std::int64_t v) {
        if (sqlite3_bind_int64(s, i, v) != SQLITE_OK)
            throw Error("QUEUE_ERROR", "Unable to bind integer");
    }
    bool row() {
        int r = sqlite3_step(s);
        if (r == SQLITE_ROW)
            return true;
        if (r == SQLITE_DONE)
            return false;
        throw Error("QUEUE_ERROR", "Database operation failed");
    }
    std::string str(int i) {
        auto p = sqlite3_column_text(s, i);
        return p ? reinterpret_cast<const char *>(p) : "";
    }
};
static void exec(sqlite3 *db, const char *sql) {
    if (sqlite3_exec(db, sql, nullptr, nullptr, nullptr) != SQLITE_OK)
        throw Error("QUEUE_ERROR", "Database transaction failed");
}
struct Transaction {
    sqlite3 *db;
    bool committed = false;
    explicit Transaction(sqlite3 *d) : db(d) { exec(db, "BEGIN IMMEDIATE"); }
    ~Transaction() {
        if (!committed)
            sqlite3_exec(db, "ROLLBACK", nullptr, nullptr, nullptr);
    }
    void commit() {
        exec(db, "COMMIT");
        committed = true;
    }
};
Store::Store(const std::string &file) {
    if (sqlite3_open_v2(file.c_str(), &db_,
                        SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX,
                        nullptr) != SQLITE_OK) {
        if (db_)
            sqlite3_close(db_);
        db_ = nullptr;
        throw Error("QUEUE_ERROR", "Cannot open data store");
    }
    try {
        sqlite3_busy_timeout(db_, 5000);
        {
            Statement v(db_, "PRAGMA user_version");
            v.row();
            if (sqlite3_column_int(v.s, 0) > 1)
                throw Error("SCHEMA_VERSION_UNSUPPORTED", "Refusing database downgrade");
        }
        exec(db_, "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS "
                  "config(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT NOT NULL); CREATE TABLE IF "
                  "NOT EXISTS jobs(id TEXT PRIMARY KEY,printer TEXT NOT NULL,document TEXT NOT "
                  "NULL,profile TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT "
                  "NULL,created INTEGER NOT NULL,next INTEGER NOT NULL,error TEXT,doc_type TEXT); "
                  "CREATE INDEX IF NOT EXISTS due ON jobs(status,next); PRAGMA user_version=1;");
        // Added after the first release, so it is applied to an existing queue rather than
        // requiring a schema version bump.
        sqlite3_exec(db_, "ALTER TABLE jobs ADD COLUMN doc_type TEXT", nullptr, nullptr, nullptr);
        Statement recover(db_, "UPDATE jobs SET status='failed',error=? WHERE status='printing'");
        recover.bind(1, unknown().json().dump());
        recover.row();
    } catch (...) {
        sqlite3_close(db_);
        db_ = nullptr;
        throw;
    }
}
Store::~Store() { sqlite3_close(db_); }
Json Store::config() {
    std::lock_guard<std::mutex> lock(mutex_);
    Statement q(db_, "SELECT json FROM config WHERE id=1");
    auto c = q.row() ? Json::parse(q.str(0)) : default_config();
    validate_config(c);
    return c;
}
void Store::save(const Json &c) {
    validate_config(c);
    std::lock_guard<std::mutex> lock(mutex_);
    Statement q(db_,
                "INSERT INTO config VALUES(1,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json");
    q.bind(1, c.dump());
    q.row();
}
Json Store::job_unlocked(const std::string &id) {
    Statement q(db_, "SELECT id,printer,status,attempts,created,next,error,doc_type FROM jobs "
                     "WHERE id=?");
    q.bind(1, id);
    if (!q.row())
        throw Error("JOB_NOT_FOUND", "Job ID not found");
    Json error = nullptr;
    if (sqlite3_column_type(q.s, 6) != SQLITE_NULL)
        error = Json::parse(q.str(6));
    return {{"jobId", q.str(0)},
            {"printerId", q.str(1)},
            {"status", q.str(2)},
            {"attempts", sqlite3_column_int(q.s, 3)},
            {"createdAt", sqlite3_column_int64(q.s, 4)},
            {"nextAt", sqlite3_column_int64(q.s, 5)},
            // Which document type this job carries. The queue window explains a `page` or `escpos`
            // job differently from an invoice, and support questions are about exactly that.
            {"documentType", sqlite3_column_type(q.s, 7) == SQLITE_NULL
                                 ? Json("")
                                 : Json(q.str(7))},
            {"error", error}};
}
Json Store::get(const std::string &id) {
    std::lock_guard<std::mutex> lock(mutex_);
    return job_unlocked(id);
}
Json Store::enqueue(const std::string &id, const std::string &printer, const Json &input) {
    require(valid_id(id) && valid_id(printer), "Invalid ID");
    document(input);
    Json doc = input;
    if (doc["type"] == "invoice" && !doc["data"].contains("footer"))
        doc["data"]["footer"] = "";
    std::lock_guard<std::mutex> lock(mutex_);
    Transaction tx(db_);
    Statement old(db_, "SELECT printer,document FROM jobs WHERE id=?");
    old.bind(1, id);
    if (old.row()) {
        if (old.str(0) != printer || old.str(1) != doc.dump())
            throw Error("JOB_ID_CONFLICT", "This ID belongs to another document/printer");
        tx.commit();
        return job_unlocked(id);
    }
    Statement cfg(db_, "SELECT json FROM config WHERE id=1");
    if (!cfg.row())
        throw Error("PRINTER_NOT_FOUND", "Configure a printer locally first");
    Json c = Json::parse(cfg.str(0)), p;
    for (const auto &candidate : c["printers"])
        if (candidate["id"] == printer)
            p = candidate;
    if (p.is_null())
        throw Error("PRINTER_NOT_FOUND", "Printer not configured");
    Statement count(db_, "SELECT COUNT(*) FROM jobs WHERE status IN ('queued','printing')");
    count.row();
    if (sqlite3_column_int(count.s, 0) >= 256)
        throw Error("QUEUE_FULL", "Resolve pending jobs first");
    Statement add(db_, "INSERT INTO jobs(id,printer,document,profile,status,attempts,created,next,"
                        "error,doc_type) VALUES(?,?,?,?,'queued',0,?,?,NULL,?)");
    add.bind(1, id);
    add.bind(2, printer);
    add.bind(3, doc.dump());
    add.bind(4, p.dump());
    add.bind(5, now());
    add.bind(6, now());
    add.bind(7, doc["type"].get<std::string>());
    add.row();
    tx.commit();
    return job_unlocked(id);
}
Json Store::queue() {
    std::lock_guard<std::mutex> lock(mutex_);
    Statement q(db_, "SELECT id FROM jobs ORDER BY CASE WHEN status IN ('queued','printing') THEN "
                     "0 ELSE 1 END,created DESC,rowid DESC LIMIT 500");
    Json out = Json::array();
    while (q.row())
        out.push_back(job_unlocked(q.str(0)));
    return out;
}
Json Store::claim(std::int64_t time) {
    std::lock_guard<std::mutex> lock(mutex_);
    Transaction tx(db_);
    Statement q(db_,
                "SELECT id,profile,document FROM jobs WHERE status='queued' AND next<=? AND NOT "
                "EXISTS(SELECT 1 FROM jobs prior WHERE prior.printer=jobs.printer AND prior.status "
                "IN ('queued','printing') AND prior.rowid<jobs.rowid) ORDER BY rowid LIMIT 1");
    q.bind(1, time);
    if (!q.row()) {
        tx.commit();
        return nullptr;
    }
    auto id = q.str(0);
    Json work = {{"profile", Json::parse(q.str(1))}, {"document", Json::parse(q.str(2))}};
    Statement u(db_, "UPDATE jobs SET status='printing',attempts=attempts+1,error=NULL WHERE id=?");
    u.bind(1, id);
    u.row();
    tx.commit();
    work["job"] = job_unlocked(id);
    return work;
}
Json Store::finish(const std::string &id, const Json &error, int max, std::int64_t time) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto job = job_unlocked(id);
    if (job["status"] != "printing")
        throw Error("QUEUE_ERROR", "Job is not claimed");
    bool retry = !error.is_null() && error.value("retryable", false) &&
                 !error.value("uncertain", false) && job["attempts"].get<int>() < max;
    Statement u(db_, "UPDATE jobs SET status=?,next=?,error=? WHERE id=?");
    u.bind(1, error.is_null() ? "completed" : retry ? "queued" : "failed");
    u.bind(2, time + (retry ? backoff(job["attempts"]) : 0));
    if (error.is_null())
        sqlite3_bind_null(u.s, 3);
    else
        u.bind(3, error.dump());
    u.bind(4, id);
    u.row();
    return job_unlocked(id);
}
Json Store::cancel(const std::string &id) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto job = job_unlocked(id);
    if (job["status"] == "cancelled")
        return job;
    if (job["status"] != "queued")
        throw Error(
            "JOB_NOT_CANCELLABLE",
            "Only queued jobs can be cancelled; Windows spooler handoffs cannot be recalled here");
    Statement u(db_, "UPDATE jobs SET status='cancelled' WHERE id=?");
    u.bind(1, id);
    u.row();
    return job_unlocked(id);
}
// Empty the queue: cancel every queued job and delete finished history. A job in 'printing'
// is never touched — the spooler may already own its bytes. Deleting history removes the
// duplicate-submission protection of those job IDs (docs/protocol.md).
Json Store::clear() {
    std::lock_guard<std::mutex> lock(mutex_);
    Transaction tx(db_);
    std::vector<std::string> queued;
    {
        Statement q(db_, "SELECT id FROM jobs WHERE status='queued' ORDER BY rowid");
        while (q.row())
            queued.push_back(q.str(0));
    }
    {
        Statement u(db_, "UPDATE jobs SET status='cancelled' WHERE status='queued'");
        u.row();
    }
    Json cancelled = Json::array();
    for (const auto &id : queued)
        cancelled.push_back(job_unlocked(id));
    {
        Statement d(db_, "DELETE FROM jobs WHERE status != 'printing'");
        d.row();
    }
    int removed = sqlite3_changes(db_);
    tx.commit();
    // `cancelledJobs` feeds the event broadcast; clients receive {cancelled, removed} counts.
    return {{"cancelledJobs", cancelled}, {"removed", removed}};
}
} // namespace mv
