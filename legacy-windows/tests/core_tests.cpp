#include "core.hpp"
#include "html.hpp"
#include <atomic>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <thread>
using namespace mv;
static int checks = 0;
static void check(bool value, const char *reason) {
    ++checks;
    if (!value)
        throw std::runtime_error(reason);
}
template <class F> void rejects(F f, const char *code = nullptr) {
    try {
        f();
    } catch (const Error &e) {
        check(!code || e.code == code, "Unexpected error code");
        return;
    }
    throw std::runtime_error("Invalid input was accepted");
}
Json profile() {
    return {{"id", "p1"},
            {"name", "Test"},
            {"connection", {{"type", "spooler"}, {"queueName", "Test queue"}}},
            {"paperMm", 80},
            {"widthDots", 576},
            {"copies", 1},
            {"cut", true},
            {"fontFamily", "Noto Sans Arabic"},
            {"fontSize", 24}};
}
Json network_profile() {
    return {{"id", "n1"},
            {"name", "LAN"},
            {"connection", {{"type", "network"}, {"host", "192.168.1.50"}, {"port", 9100}}},
            {"paperMm", 58},
            {"widthDots", 384},
            {"copies", 1},
            {"cut", true},
            {"fontFamily", "Noto Sans Arabic"},
            {"fontSize", 24}};
}
Json receipt() { return {{"type", "receipt"}, {"lines", {u8"سلام دنیا", "Test"}}}; }
int main() {
    try {
        for (const char *type :
             {"hello", "ping", "agent.status", "printers.list", "queue.list", "agent.shutdown"}) {
            Json r = {{"version", 1}, {"requestId", "r1"}, {"type", type}};
            check(parse_request(r.dump())["type"] == type, "valid no-argument command");
            r["host"] = "127.0.0.1";
            rejects([&] { parse_request(r.dump()); }, "INVALID_PAYLOAD");
        }
        rejects([] {
            parse_request(R"({"version":1,"requestId":"r1","type":"ping","type":"hello"})");
        });
        rejects([] { parse_request(R"({"version":2,"requestId":"r1","type":"ping"})"); },
                "PROTOCOL_VERSION");
        rejects([] { parse_request(R"({"version":1,"requestId":"r1","type":"print"})"); });
        rejects([] { document({{"type", "receipt"}, {"lines", {"\x1b@"}}}); });
        auto bad = receipt();
        bad["host"] = "x";
        rejects([&] { document(bad); });
        Json invoice = {
            {"type", "invoice"},
            {"data",
             {{"storeName", u8"کافه"},
              {"orderNumber", "1"},
              {"items", Json::array({{{"name", u8"چای"}, {"quantity", 2}, {"unitPrice", 100}}})},
              {"total", 200}}}};
        check(lines(invoice).size() >= 6, "semantic invoice rendering");
        invoice["data"]["items"][0]["quantity"] = 1.5;
        rejects([&] { document(invoice); });
        auto c = default_config();
        c["printers"].push_back(profile());
        c["routes"].push_back({{"role", "invoice"}, {"printerId", "p1"}, {"autoPrint", true}});
        validate_config(c);
        const auto advertised_spooler = legacy_printer_info(profile());
        check(advertised_spooler["rawPassthrough"] == true,
              "Legacy advertises raw passthrough for a Windows spooler printer");
        check(!profile().contains("rawPassthrough"),
              "raw passthrough capability is response metadata, not saved config");
        const auto advertised_network = legacy_printer_info(network_profile());
        check(advertised_network["rawPassthrough"] == false,
              "Legacy does not change direct network printer routing");
        auto invalid = c;
        invalid["printers"][0]["widthDots"] = 385;
        rejects([&] { validate_config(invalid); });
        auto net = default_config();
        net["printers"].push_back(network_profile());
        net["routes"].push_back({{"role", "invoice"}, {"printerId", "n1"}, {"autoPrint", true}});
        validate_config(net);
        auto &nc = net["printers"][0]["connection"];
        for (auto bad : {std::make_pair(std::string("127.0.0.1"), 9100),
                         {"169.254.169.254", 9100},
                         {"8.8.8.8", 9100},
                         {"224.0.0.1", 9100},
                         {"192.168.1.0", 9100},
                         {"192.168.1.255", 9100},
                         {"172.15.0.1", 9100},
                         {"172.32.0.1", 9100},
                         {"192.168.001.050", 9100},
                         {"192.168.1", 9100},
                         {"localhost", 9100},
                         {"10.0.0.1", 0},
                         {"10.0.0.1", 70000}}) {
            nc["host"] = bad.first;
            nc["port"] = bad.second;
            rejects([&] { validate_config(net); });
        }
        for (const char *good : {"10.0.0.5", "172.16.3.4", "172.31.255.254", "192.168.0.1"}) {
            nc["host"] = good;
            nc["port"] = 9100;
            validate_config(net);
        }
        nc["type"] = "usb";
        rejects([&] { validate_config(net); }, "INVALID_CONFIG");
        nc["type"] = "network";
        nc["extra"] = 1;
        rejects([&] { validate_config(net); });
        nc.erase("extra");
        // printer.save upsert semantics.
        auto one = upsert_printer(default_config(), profile());
        check(one["printers"].size() == 1 && one["printers"][0]["id"] == "p1",
              "upsert adds a printer");
        auto two = upsert_printer(one, network_profile());
        check(two["printers"].size() == 2, "upsert preserves existing printers");
        auto renamed = profile();
        renamed["name"] = "Renamed";
        auto same = upsert_printer(two, renamed);
        check(same["printers"].size() == 2 && same["printers"][0]["name"] == "Renamed",
              "upsert replaces by id without duplicating");
        Json usb = profile();
        usb["connection"] = {{"type", "usb"}, {"vendorId", 1}};
        rejects([&] { upsert_printer(default_config(), usb); }, "INVALID_CONFIG");
        auto full = default_config();
        for (int i = 0; i < 16; ++i) {
            Json p = profile();
            p["id"] = "p" + std::to_string(i);
            full["printers"].push_back(p);
        }
        Json extra = profile();
        extra["id"] = "p99";
        rejects([&] { upsert_printer(full, extra); }, "INVALID_CONFIG");
        std::vector<unsigned char> pixels(48 * 2, 0x80);
        auto bytes = raster(384, 2, pixels, true);
        check(bytes[0] == 27 && bytes[1] == 64 && bytes[2] == 29 && bytes.back() == 0,
              "raster header and cut");
        rejects([] { raster(384, 2, {}, true); });
        check(backoff(1) == 2 && backoff(100) == 60, "backoff bounds");
        // A spooler job that never reached WritePrinter must not be reported as an unknown
        // outcome: the operator would be told the paper may have printed when nothing was sent.
        auto opened = spool_report_parse("stage=2\nwin32=1801\n");
        check(opened.stage == 2 && opened.win32 == 1801, "spool report parsed");
        auto rejected = spool_failure(20, opened);
        check(rejected.code == "SPOOLER_REJECTED", "rejected before write is classified");
        check(rejected.retryable && !rejected.uncertain,
              "rejected before submission is retryable and not ambiguous");
        check(std::string(rejected.what()).find("1801") != std::string::npos,
              "spooler diagnosis keeps the Windows error code");
        auto writing = spool_report_parse("stage=4\nwin32=0\n");
        auto ambiguous = spool_failure(30, writing);
        check(ambiguous.code == "PRINT_OUTCOME_UNKNOWN" && ambiguous.uncertain,
              "failure after write start is ambiguous");
        check(!ambiguous.retryable, "ambiguous outcomes never retry");
        auto slow = spool_failure(30, opened, true);
        check(slow.code == "SPOOLER_TIMEOUT" && slow.retryable && !slow.uncertain,
              "timeout before write is retryable");
        check(spool_failure(30, writing, true).uncertain,
              "timeout after write start stays ambiguous");
        check(spool_failure(10, opened).code == "PRINTER_OFFLINE", "cannot open is offline");
        check(spool_failure(11, {}, false).code == "SPOOLER_ERROR", "payload failure is internal");
        check(spool_failure(20, {}, false).code == "SPOOLER_REJECTED",
              "missing report is still conservative");
        // The `page` document prints exactly the page the website designed: the agent must accept
        // an image, or markup when no image decoder is available, and refuse anything that would
        // let the page run code or fetch resources on the cashier PC.
        auto page_doc = Json({ {"type", "page"}, {"png", "iVBORw0KGgo="} });
        check(source(page_doc).png.size() == 8 && source(page_doc).html.empty(),
              "page image accepted");
        check(source(Json({ {"type", "page"}, {"html", "<p>hi</p>"} })).html == "<p>hi</p>",
              "page markup accepted");
        rejects([&] { document(Json({ {"type", "page"} })); }, "INVALID_PAYLOAD");
        // Base64 is decoded when the page is prepared for printing (`source`), not while it is
        // parsed: the queue keeps the wire text verbatim.
        document(Json({ {"type", "page"}, {"png", "!!!"} }));
        rejects([&] { source(Json({ {"type", "page"}, {"png", "!!!"} })); }, "INVALID_JOB");
        rejects([&] { document(Json({ {"type", "page"}, {"html", "<script>alert(1)</script>"} })); },
                "INVALID_PAYLOAD");
        rejects([&] {
            document(Json({ {"type", "page"}, {"html", "<p onclick='javascript:x()'>x</p>"} }));
        }, "INVALID_PAYLOAD");
        rejects([&] {
            document(Json({ {"type", "page"}, {"html", "<p style='width:expression(1)'>x</p>"} }));
        }, "INVALID_PAYLOAD");
        rejects([&] { document(Json({ {"type", "page"}, {"html", "<p>x</p>"}, {"raw", 1} })); },
                "INVALID_PAYLOAD");
        rejects([&] { lines(page_doc); }, "INVALID_JOB");
        // Raw ESC/POS from the website is the same byte stream the site sends to a LAN printer, so
        // it is transported verbatim: no template, no added initialize/feed/cut.
        auto raw = Json({ {"type", "escpos"}, {"commands", {27, 64, 27, 97, 1}} });
        auto raw_bytes_value = escpos_bytes(raw);
        check(raw_bytes_value == std::vector<unsigned char>({27, 64, 27, 97, 1}),
              "raw bytes preserved verbatim");
        check(escpos_bytes(Json({ {"type", "escpos"}, {"commands", {29, 86, 0}},
                                  {"data", "G0A="} })) ==
                  std::vector<unsigned char>({29, 86, 0, 27, 64}),
              "commands precede decoded data");
        check(website_document(raw) && website_document(page_doc) &&
                  !website_document(receipt()) && !website_document(invoice),
              "website documents are identified");
        document(raw);
        rejects([&] { lines(raw); }, "INVALID_JOB");
        rejects([&] { document(Json({ {"type", "escpos"} })); }, "INVALID_PAYLOAD");
        rejects([&] { document(Json({ {"type", "escpos"}, {"commands", {300}}})); },
                "INVALID_PAYLOAD");
        rejects([&] { document(Json({ {"type", "escpos"}, {"commands", {27, 64}}, {"raw", 1}})); },
                "INVALID_PAYLOAD");
        rejects([&] { escpos_bytes(Json({ {"type", "escpos"}, {"data", "not base64!!"} })); },
                "RAW_ESC_POS_INVALID");
        rejects([&] { escpos_bytes(Json({ {"type", "escpos"}, {"commands", std::vector<int>{}}})); },
                "RAW_ESC_POS_INVALID");
        // A byte stream that does not start with a printer command is refused instead of being
        // handed to the spooler as an arbitrary binary document.
        rejects([&] { escpos_bytes(Json({ {"type", "escpos"}, {"commands", {65, 66, 67}}})); },
                "RAW_ESC_POS_INVALID");
        rejects([&] { escpos_bytes(Json({ {"type", "escpos"}, {"commands", {27, 64}},
                                          {"data", std::string(1400000, 'A')} })); },
                "RAW_PAYLOAD_TOO_LARGE");
        Json raw_request = { {"version", 1}, {"requestId", "r1"}, {"type", "print"},
                             {"printerId", "p1"}, {"jobId", "order:9:raw"},
                             {"document", raw} };
        check(parse_request(raw_request.dump())["document"]["type"] == "escpos",
              "raw document reaches the queue");
        Json page_request = { {"version", 1}, {"requestId", "r1"}, {"type", "print"},
                              {"printerId", "p1"}, {"jobId", "order:9:page"},
                              {"document", page_doc} };
        check(parse_request(page_request.dump())["document"]["type"] == "page",
              "page document reaches the queue");
        const std::string file = "legacy-core-test.sqlite3";
        std::remove(file.c_str());
        {
            Store s(file);
            s.save(c);
            s.enqueue("order:1", "p1", receipt());
            s.enqueue("order:1", "p1", receipt());
            check(s.queue().size() == 1, "persistent dedup");
            auto changed = receipt();
            changed["lines"][0] = "different";
            rejects([&] { s.enqueue("order:1", "p1", changed); }, "JOB_ID_CONFLICT");
            auto w = s.claim(now());
            check(w["job"]["attempts"] == 1, "atomic claim");
            s.finish("order:1", Error("PRINTER_OFFLINE", "Offline", true).json(), 3, now());
            check(s.claim(now()).is_null(), "backoff respected");
            check(!s.claim(now() + 10).is_null(), "retry becomes due");
        }
        {
            Store s(file);
            auto j = s.get("order:1");
            check(j["status"] == "failed" && j["error"]["uncertain"] == true,
                  "crash printing becomes unknown");
            check(s.enqueue("order:1", "p1", receipt())["status"] == "failed",
                  "failed ID not silently retried");
            s.enqueue("order:2", "p1", receipt());
            s.claim(now());
            s.finish("order:2", nullptr, 3, now());
            check(s.enqueue("order:2", "p1", receipt())["status"] == "completed",
                  "completed dedup");
            // The queue window shows which document a job carries, so a support question about
            // "the agent printed its own ticket" can be answered from the agent itself.
            s.enqueue("raw:1", "p1", Json({ {"type", "escpos"}, {"commands", {27, 64}} }));
            check(s.claim(now())["document"]["type"] == "escpos", "raw document is queued");
            s.finish("raw:1", nullptr, 3, now());
            check(s.get("raw:1")["documentType"] == "escpos",
                  "queued job reports its document type");
            check(s.get("order:2")["documentType"] == "receipt",
                  "receipt jobs report their document type");
            s.enqueue("order:3", "p1", receipt());
            check(s.cancel("order:3")["status"] == "cancelled", "cancel queued");
            rejects([&] { s.cancel("order:2"); }, "JOB_NOT_CANCELLABLE");
            s.enqueue("order:4", "p1", receipt());
            s.claim(now());
            s.finish("order:4", unknown().json(), 5, now());
            check(s.get("order:4")["status"] == "failed", "ambiguous errors never retry");
            std::atomic<int> failures{0};
            std::vector<std::thread> threads;
            for (int i = 0; i < 8; ++i)
                threads.emplace_back([&] {
                    try {
                        s.enqueue("concurrent:1", "p1", receipt());
                    } catch (...) {
                        ++failures;
                    }
                });
            for (auto &t : threads)
                t.join();
            check(failures == 0, "concurrent enqueue");
            // order:1 restored, order:2, order:4, raw:1, order:3 and one concurrent:1 row.
            check(s.queue().size() == 6, "one concurrent row");
        }
        std::remove(file.c_str());
        std::cout << checks << " checks passed\n";
        return 0;
    } catch (const std::exception &e) {
        std::cerr << "FAILED: " << e.what() << "\n";
        return 1;
    }
}
