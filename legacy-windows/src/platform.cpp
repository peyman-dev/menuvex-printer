#include "platform.hpp"
#include "html.hpp"
#include <algorithm>
#include <atomic>
#include <mutex>
#include <thread>
#include <vector>
#include <bcrypt.h>
#include <cstring>
#include <fstream>
#include <sddl.h>
#include <shlobj.h>
#include <usp10.h>
#include <wincred.h>
#include <wincrypt.h>
#include <winspool.h>
#include <ws2tcpip.h>
namespace mv {
struct Handle {
    HANDLE h = nullptr;
    ~Handle() {
        if (h && h != INVALID_HANDLE_VALUE)
            CloseHandle(h);
    }
    operator HANDLE() const { return h; }
};
std::wstring wide(const std::string &s) {
    if (s.empty())
        return {};
    int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()),
                                nullptr, 0);
    if (!n)
        throw Error("INVALID_PAYLOAD", "Invalid UTF-8");
    std::wstring w(n, 0);
    MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), &w[0],
                        n);
    return w;
}
std::string utf8(const std::wstring &s) {
    if (s.empty())
        return {};
    int n = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()),
                                nullptr, 0, nullptr, nullptr);
    if (!n)
        throw Error("INVALID_PAYLOAD", "Invalid UTF-16");
    std::string out(n, 0);
    WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()),
                        &out[0], n, nullptr, nullptr);
    return out;
}
std::wstring executable() {
    std::vector<wchar_t> b(32768);
    DWORD n = GetModuleFileNameW(nullptr, b.data(), static_cast<DWORD>(b.size()));
    if (!n || n == b.size())
        throw Error("STARTUP_ERROR", "Cannot locate executable");
    return {b.data(), n};
}
std::wstring data_directory() {
    PWSTR root = nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &root)))
        throw Error("STORAGE_ERROR", "LocalAppData unavailable");
    std::wstring dir = std::wstring(root) + L"\\MenuVexPrinterLegacy";
    CoTaskMemFree(root);
    Handle token;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token.h))
        throw Error("STORAGE_ERROR", "Cannot inspect user identity");
    DWORD bytes = 0;
    GetTokenInformation(token, TokenUser, nullptr, 0, &bytes);
    std::vector<unsigned char> info(bytes);
    if (!GetTokenInformation(token, TokenUser, info.data(), bytes, &bytes))
        throw Error("STORAGE_ERROR", "Cannot inspect user identity");
    LPWSTR sid = nullptr;
    if (!ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER *>(info.data())->User.Sid, &sid))
        throw Error("STORAGE_ERROR", "Cannot encode identity");
    std::wstring sddl = L"D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;" + std::wstring(sid) + L")";
    LocalFree(sid);
    PSECURITY_DESCRIPTOR sd = nullptr;
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1, &sd,
                                                              nullptr))
        throw Error("STORAGE_ERROR", "Cannot protect storage");
    SECURITY_ATTRIBUTES sa = {sizeof(sa), sd, FALSE};
    BOOL made = CreateDirectoryW(dir.c_str(), &sa);
    DWORD error = GetLastError();
    if (!made && error != ERROR_ALREADY_EXISTS) {
        LocalFree(sd);
        throw Error("STORAGE_ERROR", "Cannot create storage directory");
    }
    BOOL secured = SetFileSecurityW(
        dir.c_str(), DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION, sd);
    LocalFree(sd);
    if (!secured)
        throw Error("STORAGE_ERROR", "Cannot restrict storage permissions");
    return dir;
}
std::string read_file(const std::wstring &path, std::size_t max) {
    Handle h;
    h.h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                      FILE_ATTRIBUTE_NORMAL, nullptr);
    LARGE_INTEGER size{};
    if (h.h == INVALID_HANDLE_VALUE || !GetFileSizeEx(h, &size) || size.QuadPart < 0 ||
        static_cast<unsigned long long>(size.QuadPart) > max)
        throw Error("STORAGE_ERROR", "Cannot read bounded data file");
    std::string out(static_cast<std::size_t>(size.QuadPart), '\0');
    DWORD read = 0;
    if (!out.empty() && (!ReadFile(h, &out[0], static_cast<DWORD>(out.size()), &read, nullptr) ||
                         read != out.size()))
        throw Error("STORAGE_ERROR", "Incomplete data read");
    return out;
}
void write_file(const std::wstring &path, const std::string &data) {
    Handle h;
    h.h = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL,
                      nullptr);
    if (h.h == INVALID_HANDLE_VALUE)
        throw Error("STORAGE_ERROR", "Cannot create temporary file");
    DWORD written = 0;
    if (!WriteFile(h, data.data(), static_cast<DWORD>(data.size()), &written, nullptr) ||
        written != data.size() || !FlushFileBuffers(h))
        throw Error("STORAGE_ERROR", "Cannot persist temporary data");
}
std::string base64(const std::vector<unsigned char> &data) {
    DWORD n = 0;
    DWORD flags = CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF;
    if (!CryptBinaryToStringA(data.data(), static_cast<DWORD>(data.size()), flags, nullptr, &n))
        throw Error("AUTH_FAILED", "Base64 unavailable");
    std::string out(n, 0);
    if (!CryptBinaryToStringA(data.data(), static_cast<DWORD>(data.size()), flags, &out[0], &n))
        throw Error("AUTH_FAILED", "Base64 unavailable");
    while (!out.empty() && out.back() == 0)
        out.pop_back();
    return out;
}
std::vector<unsigned char> unbase64(const std::string &s) {
    DWORD n = 0;
    if (s.size() > 2 * 1024 * 1024 ||
        !CryptStringToBinaryA(s.data(), static_cast<DWORD>(s.size()),
                              CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT, nullptr, &n, nullptr,
                              nullptr))
        throw Error("AUTH_FAILED", "Invalid base64");
    std::vector<unsigned char> out(n);
    if (!CryptStringToBinaryA(s.data(), static_cast<DWORD>(s.size()),
                              CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT, out.data(), &n, nullptr,
                              nullptr))
        throw Error("AUTH_FAILED", "Invalid base64");
    return out;
}
static std::vector<unsigned char> random_bytes() {
    std::vector<unsigned char> b(32);
    if (BCryptGenRandom(nullptr, b.data(), static_cast<ULONG>(b.size()),
                        BCRYPT_USE_SYSTEM_PREFERRED_RNG) < 0)
        throw Error("SECURE_STORAGE_UNAVAILABLE", "Secure random unavailable");
    return b;
}
std::string random_base64() {
    auto b = random_bytes();
    auto s = base64(b);
    SecureZeroMemory(b.data(), b.size());
    return s;
}
static const wchar_t *credential = L"MenuVex.Printer.Legacy.Pairing.v1";
static void store_key(const std::vector<unsigned char> &b) {
    CREDENTIALW c{};
    c.Type = CRED_TYPE_GENERIC;
    c.TargetName = const_cast<LPWSTR>(credential);
    c.CredentialBlobSize = static_cast<DWORD>(b.size());
    c.CredentialBlob = const_cast<LPBYTE>(b.data());
    c.Persist = CRED_PERSIST_LOCAL_MACHINE;
    if (!CredWriteW(&c, 0))
        throw Error("SECURE_STORAGE_UNAVAILABLE", "Windows Credential Manager unavailable");
}
Secret::Secret() {
    PCREDENTIALW c = nullptr;
    if (CredReadW(credential, CRED_TYPE_GENERIC, 0, &c)) {
        if (c->CredentialBlobSize != 32) {
            CredFree(c);
            throw Error("SECURE_STORAGE_UNAVAILABLE", "Invalid saved pairing credential");
        }
        key_.assign(c->CredentialBlob, c->CredentialBlob + 32);
        SecureZeroMemory(c->CredentialBlob, c->CredentialBlobSize);
        CredFree(c);
    } else if (GetLastError() == ERROR_NOT_FOUND) {
        key_ = random_bytes();
        store_key(key_);
    } else
        throw Error("SECURE_STORAGE_UNAVAILABLE", "Unlock Windows Credential Manager");
}
Secret::~Secret() { SecureZeroMemory(key_.data(), key_.size()); }
std::string Secret::reveal() {
    std::lock_guard<std::mutex> l(mutex_);
    return base64(key_);
}
void Secret::rotate() {
    std::lock_guard<std::mutex> l(mutex_);
    auto b = random_bytes();
    store_key(b);
    SecureZeroMemory(key_.data(), key_.size());
    key_.swap(b);
    SecureZeroMemory(b.data(), b.size());
}
std::string Secret::proof(const std::string &nonce, const std::string &origin, bool server) {
    std::lock_guard<std::mutex> l(mutex_);
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    BCRYPT_HASH_HANDLE hash = nullptr;
    std::vector<unsigned char> digest(32);
    auto message =
        std::string(server ? "menuvex-print-agent:server:v1\n" : "menuvex-print-agent:v1\n") +
        nonce + "\n" + origin;
    auto status = BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr,
                                              BCRYPT_ALG_HANDLE_HMAC_FLAG);
    if (status >= 0)
        status = BCryptCreateHash(algorithm, &hash, nullptr, 0, key_.data(),
                                  static_cast<ULONG>(key_.size()), 0);
    if (status >= 0)
        status = BCryptHashData(hash, reinterpret_cast<PUCHAR>(&message[0]),
                                static_cast<ULONG>(message.size()), 0);
    if (status >= 0)
        status = BCryptFinishHash(hash, digest.data(), 32, 0);
    if (hash)
        BCryptDestroyHash(hash);
    if (algorithm)
        BCryptCloseAlgorithmProvider(algorithm, 0);
    if (status < 0)
        throw Error("AUTH_FAILED", "HMAC unavailable");
    return base64(digest);
}
bool Secret::verify(const std::string &nonce, const std::string &origin,
                    const std::string &supplied) {
    try {
        auto expected = unbase64(proof(nonce, origin, false));
        auto actual = unbase64(supplied);
        if (actual.size() != expected.size())
            return false;
        unsigned char diff = 0;
        for (std::size_t i = 0; i < actual.size(); ++i)
            diff |= actual[i] ^ expected[i];
        return diff == 0;
    } catch (...) {
        return false;
    }
}
void autostart(bool enabled) {
    HKEY key = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0,
                        nullptr, 0, KEY_SET_VALUE, nullptr, &key, nullptr) != ERROR_SUCCESS)
        throw Error("AUTOSTART_ERROR", "Cannot access login startup settings");
    LSTATUS result;
    if (enabled) {
        auto command = L"\"" + executable() + L"\" --background";
        result = RegSetValueExW(key, L"MenuVexPrinterLegacy", 0, REG_SZ,
                                reinterpret_cast<const BYTE *>(command.c_str()),
                                static_cast<DWORD>((command.size() + 1) * sizeof(wchar_t)));
    } else {
        result = RegDeleteValueW(key, L"MenuVexPrinterLegacy");
        if (result == ERROR_FILE_NOT_FOUND)
            result = ERROR_SUCCESS;
    }
    RegCloseKey(key);
    if (result != ERROR_SUCCESS)
        throw Error("AUTOSTART_ERROR", "Cannot update login startup settings");
}
std::vector<std::string> installed_printers() {
    DWORD needed = 0, count = 0;
    DWORD flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
    EnumPrintersW(flags, nullptr, 4, nullptr, 0, &needed, &count);
    if (needed == 0) {
        if (GetLastError() != ERROR_SUCCESS && GetLastError() != ERROR_INSUFFICIENT_BUFFER)
            throw Error("SPOOLER_UNAVAILABLE", "Windows printer enumeration failed");
        return {};
    }
    if (needed > 4 * 1024 * 1024)
        throw Error("SPOOLER_UNAVAILABLE", "Printer list is too large");
    std::vector<BYTE> b(needed);
    if (!EnumPrintersW(flags, nullptr, 4, b.data(), needed, &needed, &count))
        throw Error("SPOOLER_UNAVAILABLE", "Cannot list Windows printers");
    std::vector<std::string> out;
    auto p = reinterpret_cast<PRINTER_INFO_4W *>(b.data());
    for (DWORD i = 0; i < count; ++i)
        if (p[i].pPrinterName)
            out.push_back(utf8(p[i].pPrinterName));
    return out;
}
void load_font() {
    HRSRC r = FindResourceW(nullptr, MAKEINTRESOURCEW(102), RT_RCDATA);
    HGLOBAL h = r ? LoadResource(nullptr, r) : nullptr;
    void *data = h ? LockResource(h) : nullptr;
    DWORD n = 0;
    if (!data || !AddFontMemResourceEx(data, SizeofResource(nullptr, r), nullptr, &n) || n == 0)
        throw Error("FONT_UNAVAILABLE", "Bundled Arabic font could not load");
}
struct Analysis {
    SCRIPT_STRING_ANALYSIS a = nullptr;
    ~Analysis() {
        if (a)
            ScriptStringFree(&a);
    }
};
static bool rtl(const std::wstring &text) {
    for (wchar_t c : text) {
        if ((c >= 0x0600 && c <= 0x08ff) || (c >= 0xfb50 && c <= 0xfdff))
            return true;
        if ((c >= L'A' && c <= L'Z') || (c >= L'a' && c <= L'z'))
            return false;
    }
    return false;
}
// A line of dashes is a separator rule, drawn as pixels so the design never depends on a glyph.
static bool separator(const std::wstring &text) {
    if (text.size() < 2)
        return false;
    for (wchar_t c : text)
        if (c != L'-' && c != L'=' && c != L'*')
            return false;
    return true;
}
static int measure(HDC dc, const std::wstring &text, Analysis &a) {
    if (text.empty())
        return 0;
    DWORD flags = SSA_GLYPHS | SSA_FALLBACK | SSA_LINK | (rtl(text) ? SSA_RTL : 0);
    HRESULT hr = ScriptStringAnalyse(dc, text.data(), static_cast<int>(text.size()),
                                     static_cast<int>(text.size() * 2 + 16), -1, flags, 0, nullptr,
                                     nullptr, nullptr, nullptr, nullptr, &a.a);
    if (FAILED(hr))
        throw Error("ESC_POS_ERROR", "Arabic shaping failed");
    auto size = ScriptString_pSize(a.a);
    if (!size)
        throw Error("ESC_POS_ERROR", "Cannot measure shaped text");
    return size->cx;
}
// A `page` document is already the finished design from the front end: decode or lay out exactly
// that page and print it. No invoice template, heading or column layout is generated here.
static std::vector<unsigned char> render_page(const Json &p, const Json &doc) {
    const int width = p["widthDots"];
    auto src = source(doc);
    std::vector<unsigned char> rows;
    if (!src.png.empty()) {
        rows = raster_from_image(src.png, width);
        if (rows.empty() && src.html.empty())
            throw Error("PAGE_IMAGE_UNREADABLE",
                        "The page image from the website could not be decoded on this computer and "
                        "no HTML copy was sent. Send the page as html as well, or reinstall this "
                        "agent (the image decoder is part of Windows).",
                        false, false);
    }
    if (rows.empty()) {
        if (src.html.empty())
            throw Error("INVALID_JOB", "The page document has no printable content", false, false);
        rows = raster_from_html(src.html, width);
    }
    const std::size_t stride = static_cast<std::size_t>(width) / 8;
    if (rows.empty() || rows.size() % stride != 0)
        throw Error("INVALID_JOB", "The page image is empty", false, false);
    const int height = static_cast<int>(rows.size() / stride);
    return raster(width, height, rows, p["cut"]);
}
std::vector<unsigned char> render(const Json &p, const Json &doc) {
    document(doc);
    if (doc["type"] == "page")
        return render_page(p, doc);
    // The website's own ESC/POS bytes are the design: they go to the printer exactly as received,
    // with no initialize, feed or cut added. This is the same byte stream the site already sends
    // to a LAN printer, so a USB printer on the Windows queue prints the same receipt.
    if (doc["type"] == "escpos")
        return escpos_bytes(doc);
    int width = p["widthDots"], font_size = p["fontSize"], step = font_size * 2;
    const int margin = std::max(2, std::min(24, static_cast<int>(width * 0.02)));
    const int limit = width - margin * 2;
    struct Canvas {
        HDC dc = nullptr;
        HFONT font = nullptr;
        HBITMAP bitmap = nullptr;
        HGDIOBJ old_font = nullptr, old_bitmap = nullptr;
        ~Canvas() {
            if (dc) {
                if (old_font)
                    SelectObject(dc, old_font);
                if (old_bitmap)
                    SelectObject(dc, old_bitmap);
            }
            if (font)
                DeleteObject(font);
            if (bitmap)
                DeleteObject(bitmap);
            if (dc)
                DeleteDC(dc);
        }
    } canvas;
    canvas.dc = CreateCompatibleDC(nullptr);
    canvas.font = CreateFontW(-font_size, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
                              OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, ANTIALIASED_QUALITY,
                              DEFAULT_PITCH, L"Noto Sans Arabic");
    if (!canvas.dc || !canvas.font)
        throw Error("ESC_POS_ERROR", "Cannot create text renderer");
    canvas.old_font = SelectObject(canvas.dc, canvas.font);
    std::vector<std::wstring> wrapped;
    for (const auto &logical : lines(doc)) {
        auto text = wide(logical);
        std::size_t start = 0;
        do {
            auto end = text.find(L'\n', start);
            if (end == std::wstring::npos)
                end = text.size();
            auto part = text.substr(start, end - start);
            if (part.empty())
                wrapped.push_back(L"");
            while (!part.empty()) {
                Analysis a;
                int pixels = measure(canvas.dc, part, a);
                if (pixels <= limit) {
                    wrapped.push_back(part);
                    break;
                }
                std::size_t low = 1, high = part.size(), best = 0;
                while (low <= high) {
                    auto mid = (low + high) / 2;
                    if (mid < part.size() && part[mid] >= 0xdc00 && part[mid] <= 0xdfff)
                        --mid;
                    if (mid == 0) {
                        low = 2;
                        continue;
                    }
                    Analysis test;
                    int size = measure(canvas.dc, part.substr(0, mid), test);
                    if (size <= limit) {
                        best = mid;
                        low = mid + 1;
                        if (low < part.size() && part[low] >= 0xdc00 && part[low] <= 0xdfff)
                            ++low;
                    } else
                        high = mid - 1;
                }
                if (!best)
                    throw Error("ESC_POS_ERROR", "A glyph exceeds printer width");
                auto space = part.rfind(L' ', best - 1);
                if (space != std::wstring::npos && space > 0)
                    best = space;
                wrapped.push_back(part.substr(0, best));
                part.erase(0, best);
                while (!part.empty() && part.front() == L' ')
                    part.erase(part.begin());
                if (wrapped.size() * static_cast<std::size_t>(step) > 4096)
                    throw Error("INVALID_JOB",
                                "Receipt too tall for 4096 raster rows (" +
                                    std::to_string(wrapped.size()) + " lines at " +
                                    std::to_string(step) +
                                    " px); split it into stable part IDs or reduce the font size");
            }
            if (end == text.size())
                break;
            start = end + 1;
        } while (start <= text.size());
    }
    int height = std::max(step, static_cast<int>(wrapped.size()) * step);
    if (height > 4096)
        throw Error("INVALID_JOB", "Receipt too tall");
    BITMAPINFO info{};
    info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    info.bmiHeader.biWidth = width;
    info.bmiHeader.biHeight = -height;
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    info.bmiHeader.biCompression = BI_RGB;
    void *memory = nullptr;
    canvas.bitmap = CreateDIBSection(canvas.dc, &info, DIB_RGB_COLORS, &memory, nullptr, 0);
    if (!canvas.bitmap || !memory)
        throw Error("ESC_POS_ERROR", "Cannot create raster bitmap");
    canvas.old_bitmap = SelectObject(canvas.dc, canvas.bitmap);
    std::memset(memory, 255, static_cast<std::size_t>(width) * height * 4);
    SetBkMode(canvas.dc, TRANSPARENT);
    SetTextColor(canvas.dc, RGB(0, 0, 0));
    int y = 0;
    for (const auto &text : wrapped) {
        if (separator(text)) {
            RECT rule{margin, y + step / 2, width - margin, y + step / 2 + 2};
            FillRect(canvas.dc, &rule, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
        } else if (!text.empty()) {
            Analysis a;
            int pixels = measure(canvas.dc, text, a);
            int x = rtl(text) ? std::max(margin, width - margin - pixels) : margin;
            if (FAILED(ScriptStringOut(a.a, x, y, 0, nullptr, 0, 0, FALSE)))
                throw Error("ESC_POS_ERROR", "Cannot draw shaped text");
        }
        y += step;
    }
    GdiFlush();
    std::vector<unsigned char> bits(static_cast<std::size_t>(width / 8) * height);
    auto pixels = static_cast<unsigned char *>(memory);
    for (int yy = 0; yy < height; ++yy)
        for (int x = 0; x < width; ++x) {
            auto i = (static_cast<std::size_t>(yy) * width + x) * 4;
            if ((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3 < 160)
                bits[static_cast<std::size_t>(yy) * (width / 8) + x / 8] |=
                    static_cast<unsigned char>(0x80 >> (x % 8));
        }
    return raster(width, height, bits, p["cut"]);
}
// Direct LAN TCP/9100 transport for RFC1918 unicast IPv4, mirroring the modern Agent's network
// rules. Only ws2_32 APIs are used, so no newer OS import is introduced.
static void network_endpoint(const Json &profile, IN_ADDR &addr, u_short &port) {
    const auto &c = profile.at("connection");
    auto host = c.at("host").get<std::string>();
    port = static_cast<u_short>(c.at("port").get<int>());
    IN_ADDR parsed{};
    if (InetPtonA(AF_INET, host.c_str(), &parsed) != 1)
        throw Error("INVALID_CONFIG", "Use a literal private IPv4 address", false);
    auto *o = reinterpret_cast<unsigned char *>(&parsed);
    bool private_range = o[0] == 10 || (o[0] == 172 && o[1] >= 16 && o[1] <= 31) ||
                         (o[0] == 192 && o[1] == 168);
    if (!private_range || port == 0 || o[3] == 0 || o[3] == 255)
        throw Error("INVALID_CONFIG", "Only private LAN unicast IPv4 addresses are supported",
                    false);
    addr = parsed;
}
static void ensure_winsock() {
    static std::once_flag once;
    std::call_once(once, [] {
        WSADATA data;
        WSAStartup(MAKEWORD(2, 2), &data);
    });
}
static SOCKET lan_connect(const IN_ADDR &addr, u_short port) {
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET)
        throw Error("NETWORK_CONNECTION_FAILED", "Cannot create LAN socket", true);
    sockaddr_in target{};
    target.sin_family = AF_INET;
    target.sin_port = htons(port);
    target.sin_addr = addr;
    u_long nonblocking = 1;
    ioctlsocket(s, FIONBIO, &nonblocking);
    int result = connect(s, reinterpret_cast<sockaddr *>(&target), sizeof(target));
    if (result == SOCKET_ERROR) {
        int err = WSAGetLastError();
        if (err != WSAEWOULDBLOCK && err != WSAEINPROGRESS) {
            closesocket(s);
            throw Error("NETWORK_CONNECTION_FAILED", "Cannot reach the LAN printer", true);
        }
        fd_set writable;
        FD_ZERO(&writable);
        FD_SET(s, &writable);
        timeval timeout{3, 0};
        int ready = select(0, nullptr, &writable, nullptr, &timeout);
        if (ready <= 0) {
            closesocket(s);
            throw Error(ready == 0 ? "NETWORK_TIMEOUT" : "NETWORK_CONNECTION_FAILED",
                        ready == 0 ? "LAN printer did not accept the connection in time"
                                   : "Cannot reach the LAN printer",
                        true);
        }
        int so_error = 0;
        int len = sizeof(so_error);
        getsockopt(s, SOL_SOCKET, SO_ERROR, reinterpret_cast<char *>(&so_error), &len);
        if (so_error != 0) {
            closesocket(s);
            throw Error("NETWORK_CONNECTION_FAILED", "Cannot reach the LAN printer", true);
        }
    }
    u_long blocking = 0;
    ioctlsocket(s, FIONBIO, &blocking);
    return s;
}
void send_network(const Json &profile, const std::vector<unsigned char> &bytes) {
    ensure_winsock();
    IN_ADDR addr{};
    u_short port = 0;
    network_endpoint(profile, addr, port);
    SOCKET s = lan_connect(addr, port);
    DWORD send_timeout = 10000;
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char *>(&send_timeout),
               sizeof(send_timeout));
    std::size_t offset = 0;
    while (offset < bytes.size()) {
        int chunk = static_cast<int>(std::min<std::size_t>(16384, bytes.size() - offset));
        int written = send(s, reinterpret_cast<const char *>(bytes.data()) + offset, chunk, 0);
        if (written == SOCKET_ERROR)
            throw Error("PRINT_OUTCOME_UNKNOWN",
                        "Some bytes may have reached the LAN printer. Inspect the paper before "
                        "reprinting.",
                        false, true);
        offset += static_cast<std::size_t>(written);
    }
    shutdown(s, SD_SEND);
    closesocket(s);
}
void probe_network(const Json &profile) {
    ensure_winsock();
    IN_ADDR addr{};
    u_short port = 0;
    network_endpoint(profile, addr, port);
    SOCKET s = lan_connect(addr, port);
    closesocket(s);
}
// Passive LAN scan for RAW printers, mirroring the modern Agent's discover.network. Only ws2_32
// APIs are used, so no newer OS import is introduced. A hit is a candidate until a test print
// confirms it.
static bool probe_host(const IN_ADDR &addr, u_short port, long timeout_ms) {
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET)
        return false;
    sockaddr_in target{};
    target.sin_family = AF_INET;
    target.sin_port = htons(port);
    target.sin_addr = addr;
    u_long nonblocking = 1;
    ioctlsocket(s, FIONBIO, &nonblocking);
    bool ok = false;
    if (connect(s, reinterpret_cast<sockaddr *>(&target), sizeof(target)) == 0) {
        ok = true;
    } else {
        int err = WSAGetLastError();
        if (err == WSAEWOULDBLOCK || err == WSAEINPROGRESS) {
            fd_set writable;
            FD_ZERO(&writable);
            FD_SET(s, &writable);
            timeval timeout;
            timeout.tv_sec = timeout_ms / 1000;
            timeout.tv_usec = (timeout_ms % 1000) * 1000;
            if (select(0, nullptr, &writable, nullptr, &timeout) > 0) {
                int so_error = 0;
                int len = sizeof(so_error);
                getsockopt(s, SOL_SOCKET, SO_ERROR, reinterpret_cast<char *>(&so_error), &len);
                ok = (so_error == 0);
            }
        }
    }
    closesocket(s);
    return ok;
}
static IN_ADDR local_lan_ipv4() {
    // A "connected" UDP socket sends no packets but makes the kernel pick the LAN source address.
    SOCKET s = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (s != INVALID_SOCKET) {
        sockaddr_in remote{};
        remote.sin_family = AF_INET;
        remote.sin_port = htons(80);
        InetPtonA(AF_INET, "8.8.8.8", &remote.sin_addr);
        if (connect(s, reinterpret_cast<sockaddr *>(&remote), sizeof(remote)) == 0) {
            sockaddr_in local{};
            int len = sizeof(local);
            if (getsockname(s, reinterpret_cast<sockaddr *>(&local), &len) == 0) {
                closesocket(s);
                return local.sin_addr;
            }
        }
        closesocket(s);
    }
    IN_ADDR fallback{};
    InetPtonA(AF_INET, "192.168.1.0", &fallback);
    return fallback;
}
Json discover_network() {
    ensure_winsock();
    const u_short port = 9100;
    const IN_ADDR base = local_lan_ipv4();
    std::vector<IN_ADDR> hosts;
    for (int last = 1; last <= 254; ++last) {
        IN_ADDR candidate = base;
        auto *o = reinterpret_cast<unsigned char *>(&candidate);
        o[3] = static_cast<unsigned char>(last);
        bool private_range = o[0] == 10 || (o[0] == 172 && o[1] >= 16 && o[1] <= 31) ||
                             (o[0] == 192 && o[1] == 168);
        if (private_range && o[3] != 0 && o[3] != 255)
            hosts.push_back(candidate);
    }
    std::atomic<int> next(0);
    std::mutex guard;
    Json found = Json::array();
    auto worker = [&]() {
        for (;;) {
            int index = next.fetch_add(1);
            if (index >= static_cast<int>(hosts.size()))
                break;
            const IN_ADDR hit = hosts[static_cast<std::size_t>(index)];
            if (probe_host(hit, port, 400)) {
                char text[INET_ADDRSTRLEN] = {0};
                InetNtopA(AF_INET, &hit, text, sizeof(text));
                Json entry;
                entry["host"] = std::string(text);
                entry["port"] = static_cast<int>(port);
                std::lock_guard<std::mutex> lock(guard);
                found.push_back(entry);
            }
        }
    };
    unsigned workers = std::min<unsigned>(32, static_cast<unsigned>(hosts.size()));
    std::vector<std::thread> pool;
    for (unsigned i = 0; i < workers; ++i)
        pool.emplace_back(worker);
    for (auto &t : pool)
        t.join();
    return found;
}
// Blocking driver calls are isolated in a disposable process. Killing it never permits automatic
// replay. The child also writes a tiny progress file, so the parent can distinguish a queue that
// rejected the job *before* a single byte was handed over (retryable, nothing printed) from a
// failure after data was submitted (genuinely ambiguous).
static constexpr int ChildCannotOpen = 10;  // queue missing / spooler unavailable
static constexpr int ChildNoPayload = 11;   // the child could not read its own payload file
static constexpr int ChildRejected = 20;    // rejected before the first WritePrinter
static constexpr int ChildAfterSubmit = 30; // failed after the write started: outcome unknown
static std::wstring spool_status_path(const std::wstring &payload) { return payload + L".status"; }
static void write_status(const std::wstring &path, int stage, int win32_error) {
    Handle h;
    h.h = CreateFileW(path.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS,
                      FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h.h == INVALID_HANDLE_VALUE)
        return;
    auto text = "stage=" + std::to_string(stage) + "\nwin32=" + std::to_string(win32_error) + "\n";
    DWORD written = 0;
    WriteFile(h, text.data(), static_cast<DWORD>(text.size()), &written, nullptr);
    // The parent reads this file after a timeout/termination, so it must already be on disk.
    FlushFileBuffers(h);
}
static SpoolReport read_status(const std::wstring &path) {
    try {
        return spool_report_parse(read_file(path, 4096));
    } catch (...) {
        return {};
    }
}
int spool_child(const std::wstring &file) {
    const auto status = spool_status_path(file);
    HANDLE printer = nullptr;
    bool document = false;
    int stage = 1, win32_error = 0;
    try {
        auto j = Json::parse(read_file(file));
        auto name = wide(j.at("queueName"));
        auto bytes = unbase64(j.at("data"));
        PRINTER_DEFAULTSW defaults{};
        defaults.DesiredAccess = PRINTER_ACCESS_USE;
        if (!OpenPrinterW(&name[0], &printer, &defaults)) {
            write_status(status, stage, static_cast<int>(GetLastError()));
            return ChildCannotOpen;
        }
        stage = 2;
        write_status(status, stage, 0);
        DOC_INFO_1W doc{};
        doc.pDocName = const_cast<LPWSTR>(L"MenuVex receipt");
        doc.pDatatype = const_cast<LPWSTR>(L"RAW");
        if (!StartDocPrinterW(printer, 1, reinterpret_cast<LPBYTE>(&doc))) {
            win32_error = static_cast<int>(GetLastError());
            write_status(status, stage, win32_error);
            ClosePrinter(printer);
            return ChildRejected;
        }
        document = true;
        stage = 3;
        write_status(status, stage, 0);
        if (!StartPagePrinter(printer)) {
            win32_error = static_cast<int>(GetLastError());
            write_status(status, stage, win32_error);
            // Nothing has been written yet: drop the empty document instead of leaving a blank
            // page in the Windows queue.
            AbortPrinter(printer);
            ClosePrinter(printer);
            return ChildRejected;
        }
        // Ambiguity boundary: recorded *before* the first write, so a killed or timed-out child
        // is never misreported as "nothing was submitted".
        stage = 4;
        write_status(status, stage, 0);
        for (std::size_t offset = 0; offset < bytes.size();) {
            DWORD n = static_cast<DWORD>(std::min<std::size_t>(16384, bytes.size() - offset)),
                  written = 0;
            if (!WritePrinter(printer, bytes.data() + offset, n, &written) || written != n) {
                win32_error = static_cast<int>(GetLastError());
                write_status(status, stage, win32_error);
                AbortPrinter(printer);
                ClosePrinter(printer);
                return ChildAfterSubmit;
            }
            offset += written;
        }
        stage = 5;
        if (!EndPagePrinter(printer)) {
            write_status(status, stage, static_cast<int>(GetLastError()));
            ClosePrinter(printer);
            return ChildAfterSubmit;
        }
        if (!EndDocPrinter(printer)) {
            write_status(status, stage, static_cast<int>(GetLastError()));
            ClosePrinter(printer);
            return ChildAfterSubmit;
        }
        write_status(status, 6, 0);
        ClosePrinter(printer);
        return 0;
    } catch (...) {
        // A C++ exception carries no meaningful Win32 code; the explicit branches above record it.
        write_status(status, stage, 0);
        if (printer) {
            if (document)
                AbortPrinter(printer);
            ClosePrinter(printer);
        }
        if (stage >= 4)
            return ChildAfterSubmit;
        return stage <= 1 ? ChildNoPayload : ChildRejected;
    }
}
void send_spooler(const std::wstring &dir, const Json &p, const std::vector<unsigned char> &bytes) {
    auto random = random_base64();
    random.erase(std::remove_if(random.begin(), random.end(),
                                [](char c) { return c == '/' || c == '+' || c == '='; }),
                 random.end());
    auto file = dir + L"\\payload-" + wide(random) + L".json";
    auto status = spool_status_path(file);
    struct Cleanup {
        std::wstring payload, status;
        ~Cleanup() {
            DeleteFileW(payload.c_str());
            DeleteFileW(status.c_str());
        }
    } cleanup{file, status};
    write_file(file,
               Json({ {"queueName", p["connection"]["queueName"]}, {"data", base64(bytes)} })
                   .dump());
    auto command = L"\"" + executable() + L"\" --spool-child \"" + file + L"\"";
    std::vector<wchar_t> mutable_command(command.begin(), command.end());
    mutable_command.push_back(0);
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION pi{};
    if (!CreateProcessW(executable().c_str(), mutable_command.data(), nullptr, nullptr, FALSE,
                        CREATE_NO_WINDOW, nullptr, dir.c_str(), &startup, &pi))
        throw Error("SPOOLER_UNAVAILABLE", "Cannot start isolated print worker", true);
    Handle process{pi.hProcess}, thread{pi.hThread};
    // A real invoice is many times the size of the local test print, and a Windows 7 queue set to
    // "print directly to the printer" only returns from the handoff once the paper has moved, so
    // the child gets a generous deadline instead of being killed in the middle of a receipt.
    DWORD waited = WaitForSingleObject(process, 60000);
    auto report = read_status(status);
    auto logged = [&](const Error &failure) {
        log_code(dir, failure.code + (report.win32 ? "/" + std::to_string(report.win32) : ""));
    };
    if (waited != WAIT_OBJECT_0) {
        TerminateProcess(process, static_cast<UINT>(ChildRejected));
        WaitForSingleObject(process, 5000);
        auto failure = spool_failure(ChildAfterSubmit, report, true);
        logged(failure);
        throw failure;
    }
    DWORD code = static_cast<DWORD>(ChildRejected);
    if (!GetExitCodeProcess(process, &code))
        throw unknown();
    if (code == 0)
        return;
    auto failure = spool_failure(static_cast<int>(code), report, false);
    logged(failure);
    throw failure;
}
void log_code(const std::wstring &dir, const std::string &code) {
    static std::mutex mutex;
    std::lock_guard<std::mutex> lock(mutex);
    auto file = dir + L"\\agent.log";
    WIN32_FILE_ATTRIBUTE_DATA info{};
    if (GetFileAttributesExW(file.c_str(), GetFileExInfoStandard, &info) &&
        (info.nFileSizeHigh || info.nFileSizeLow > 1024 * 1024)) {
        DeleteFileW((dir + L"\\agent.previous.log").c_str());
        MoveFileW(file.c_str(), (dir + L"\\agent.previous.log").c_str());
    }
    Handle h;
    h.h = CreateFileW(file.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ, nullptr, OPEN_ALWAYS,
                      FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h.h != INVALID_HANDLE_VALUE) {
        auto line = std::to_string(now()) + " " + code + "\r\n";
        DWORD n;
        WriteFile(h, line.data(), static_cast<DWORD>(line.size()), &n, nullptr);
    }
}
} // namespace mv
