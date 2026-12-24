// Fallback path used only when the page image the PWA sent cannot be decoded on this PC (for
// example WIC is missing or the PNG is truncated). The HTML is laid out by the MSHTML engine that
// ships with Internet Explorer on Windows 7 — not WebView2 and not a second process — and painted
// straight into the printer raster at the printer's dot width. Printing through the Windows driver
// never uses this code path.
#include "html.hpp"
#include "platform.hpp"
#include <objbase.h>
#include <exdisp.h>
#include <mshtml.h>
#include <ole2.h>
#include <wincodec.h>

// The engine classes are registered by the OS (MSHTML); only their GUIDs live in an import
// library MinGW does not carry, so they are declared here from the public interface definitions.
static const CLSID HtmlDocumentClass = { 0x25336920,
                                         0x03f9,
                                         0x11cf,
                                         { 0x8f, 0xd0, 0x00, 0xaa, 0x00, 0x68, 0x6f, 0x13 } };
static const IID ElementRenderInterface = { 0x3050f669,
                                            0x98b5,
                                            0x11cf,
                                            { 0xbb, 0x82, 0x00, 0xaa, 0x00, 0xbd, 0xce, 0x0b } };

namespace mv {
namespace {
struct Com {
    bool ready = false;
    Com() { ready = SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)); }
    ~Com() {
        if (ready)
            CoUninitialize();
    }
    Com(const Com &) = delete;
    Com &operator=(const Com &) = delete;
};
struct Release {
    template <class T> void operator()(T *p) const {
        if (p)
            p->Release();
    }
};
template <class T> using Ptr = std::unique_ptr<T, Release>;
/// Receives a COM pointer for the duration of one call and stores it into the owning `Ptr`.
template <class T> struct Out {
    Ptr<T> &slot;
    T *raw = nullptr;
    ~Out() { slot.reset(raw); }
    operator T **() { return &raw; }
    operator void **() { return reinterpret_cast<void **>(&raw); }
};
template <class T> Out<T> out(Ptr<T> &target) { return Out<T>{target}; }
struct FreeVariant {
    void operator()(VARIANT *v) const { VariantClear(v); }
};
using Value = std::unique_ptr<VARIANT, FreeVariant>;
struct FreeString {
    void operator()(BSTR s) const {
        if (s)
            SysFreeString(s);
    }
};
using Text = std::unique_ptr<wchar_t, FreeString>;
Text bstr(const std::string &utf8) {
    auto wide = mv::wide(utf8);
    return Text(SysAllocStringLen(wide.data(), static_cast<UINT>(wide.size())));
}
struct IdleClose final : IOleInPlaceSite, IOleClientSite, IOleInPlaceFrame, IOleCommandTarget {
    std::atomic<ULONG> refs{1};
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void **out) override {
        if (!out)
            return E_POINTER;
        if (id == IID_IUnknown || id == IID_IOleClientSite || id == IID_IOleInPlaceSite) {
            *out = static_cast<IOleInPlaceSite *>(this);
        } else if (id == IID_IOleInPlaceFrame) {
            *out = static_cast<IOleInPlaceFrame *>(this);
        } else if (id == IID_IOleCommandTarget) {
            *out = static_cast<IOleCommandTarget *>(this);
        } else {
            *out = nullptr;
            return E_NOINTERFACE;
        }
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return ++refs; }
    ULONG STDMETHODCALLTYPE Release() override {
        auto left = --refs;
        if (!left)
            delete this;
        return left;
    }
    // IOleClientSite
    HRESULT STDMETHODCALLTYPE SaveObject() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE GetMoniker(DWORD, DWORD, IMoniker **m) override {
        if (m)
            *m = nullptr;
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE GetContainer(IOleContainer **c) override {
        if (c)
            *c = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE ShowObject() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE OnShowWindow(BOOL) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE RequestNewObjectLayout() override { return E_NOTIMPL; }
    // IOleWindow / IOleInPlaceSite
    HRESULT STDMETHODCALLTYPE GetWindow(HWND *w) override {
        if (w)
            *w = nullptr;
        return E_FAIL;
    }
    HRESULT STDMETHODCALLTYPE ContextSensitiveHelp(BOOL) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE CanInPlaceActivate() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE OnInPlaceActivate() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE OnUIActivate() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE GetWindowContext(IOleInPlaceFrame **frame, IOleInPlaceUIWindow **doc,
                                               LPRECT, LPRECT, LPOLEINPLACEFRAMEINFO info) override {
        if (frame) {
            *frame = static_cast<IOleInPlaceFrame *>(this);
            AddRef();
        }
        if (doc)
            *doc = nullptr;
        if (info)
            info->cb = sizeof(OLEINPLACEFRAMEINFO);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Scroll(SIZE) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE OnUIDeactivate(BOOL) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE OnInPlaceDeactivate() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE DiscardUndoState() override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE DeactivateAndUndo() override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE OnPosRectChange(LPCRECT) override { return S_OK; }
    // IOleInPlaceUIWindow / IOleInPlaceFrame
    HRESULT STDMETHODCALLTYPE GetBorder(LPRECT) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE RequestBorderSpace(LPCBORDERWIDTHS) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE SetBorderSpace(LPCBORDERWIDTHS) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE SetActiveObject(IOleInPlaceActiveObject *, LPCOLESTR) override {
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE InsertMenus(HMENU, LPOLEMENUGROUPWIDTHS) override {
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE SetMenu(HMENU, HOLEMENU, HWND) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE RemoveMenus(HMENU) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE SetStatusText(LPCOLESTR) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE EnableModeless(BOOL) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE TranslateAccelerator(LPMSG, WORD) override { return E_NOTIMPL; }
    // IOleCommandTarget (the control sends OLECMDID_STOP when it closes itself)
    HRESULT STDMETHODCALLTYPE QueryStatus(const GUID *, ULONG, OLECMD *, OLECMDTEXT *) override {
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE Exec(const GUID *, DWORD, DWORD, VARIANT *, VARIANT *) override {
        return E_NOTIMPL;
    }
};

} // namespace

std::vector<unsigned char> raster_from_html(const std::string &html, int width) {
    if (html.empty() || width < 128 || width > 832 || width % 8 != 0)
        throw Error("INVALID_JOB", "HTML page is empty or the print width is invalid", false, false);
    std::vector<unsigned char> rows;
    try {
        Com com;
        auto sink = new IdleClose();
        Ptr<IOleClientSite> client(sink);
        Ptr<IOleObject> object;
        if (FAILED(
                CoCreateInstance(HtmlDocumentClass, nullptr, CLSCTX_INPROC_SERVER,
                                 IID_IHTMLDocument2, out(object)))) {
            throw Error("HTML_RENDER_UNAVAILABLE",
                        "No HTML engine is available to render this page", false, false);
        }
        auto host = static_cast<IOleClientSite *>(sink);
        // The control must never outlive this frame with a dangling client site.
        struct Detach {
            IOleObject *object;
            ~Detach() {
                if (object)
                    object->SetClientSite(nullptr);
            }
        } detach{object.get()};
        auto result = object->SetClientSite(host);
        RECT area{0, 0, width, 64};
        if (FAILED(result) || FAILED(object->DoVerb(OLEIVERB_INPLACEACTIVATE, nullptr, host, 0,
                                                    nullptr, &area))) {
            throw Error("HTML_RENDER_UNAVAILABLE",
                        "The HTML engine could not be activated on this PC", false, false);
        }
        Ptr<IOleInPlaceObject> inplace;
        if (FAILED(object->QueryInterface(IID_IOleInPlaceObject, out(inplace)))) {
            throw Error("HTML_RENDER_UNAVAILABLE",
                        "The HTML engine has no in-place view on this PC", false, false);
        }
        Ptr<IWebBrowser2> browser;
        if (FAILED(object->QueryInterface(IID_IWebBrowser2, out(browser)))) {
            throw Error("HTML_RENDER_UNAVAILABLE", "The HTML engine has no browser interface",
                        false, false);
        }
        Ptr<IDispatch> dispatch;
        if (FAILED(browser->get_Document(out(dispatch)))) {
            throw Error("HTML_RENDER_UNAVAILABLE", "The HTML engine has no document", false, false);
        }
        Ptr<IHTMLDocument2> document;
        if (FAILED(dispatch->QueryInterface(IID_IHTMLDocument2, out(document)))) {
            throw Error("HTML_RENDER_UNAVAILABLE", "The HTML page is not a document", false, false);
        }
        auto charset = bstr("utf-8");
        document->put_charset(charset.get());
        {
            auto markup = bstr(html);
            SAFEARRAY *array = SafeArrayCreateVector(VT_VARIANT, 0, 1);
            if (!markup || !array) {
                if (array)
                    SafeArrayDestroy(array);
                throw Error("HTML_RENDER_UNAVAILABLE", "Cannot hand the page to the HTML engine",
                            false, false);
            }
            VARIANT value;
            VariantInit(&value);
            value.vt = VT_BSTR;
            value.bstrVal = markup.get();
            LONG index = 0;
            SafeArrayPutElement(array, &index, &value);
            auto written = document->write(array);
            document->close();
            SafeArrayDestroy(array);
            if (FAILED(written)) {
                throw Error("HTML_RENDER_UNAVAILABLE", "The HTML engine refused the page", false,
                            false);
            }
        }
        // Let the engine lay out the page, exactly like Internet Explorer would, and then ask the
        // body how tall it became. Pumping messages is required for the control to finish loading.
        for (int i = 0; i < 100; ++i) {
            MSG message;
            while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
            Sleep(20);
        }
        Ptr<IHTMLElement> body;
        document->get_body(out(body));
        if (!body) {
            throw Error("HTML_RENDER_UNAVAILABLE", "The HTML page has no body", false, false);
        }
        Ptr<IHTMLElement2> sized;
        body->QueryInterface(IID_IHTMLElement2, out(sized));
        LONG measured = 0;
        if (sized)
            sized->get_scrollHeight(&measured);
        // A page the engine cannot measure would silently print a blank slip, so the caller is told
        // that the image path is the only usable one.
        if (measured <= 0)
            throw Error("HTML_RENDER_UNAVAILABLE", "The HTML engine measured an empty page", false,
                        false);
        int height = std::min(static_cast<int>(measured), HtmlHead + 3800);
        Ptr<IHTMLElement> page = std::move(body);
        // Paint the page straight into the printer raster. The bitmap is released by its owner on
        // every path, including a throw from the engine.
        struct Target {
            HDC dc = nullptr;
            HBITMAP bitmap = nullptr;
            HGDIOBJ previous = nullptr;
            void *memory = nullptr;
            explicit Target(int w, int h) {
                dc = CreateCompatibleDC(nullptr);
                BITMAPINFO info{};
                info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
                info.bmiHeader.biWidth = w;
                info.bmiHeader.biHeight = -h;
                info.bmiHeader.biPlanes = 1;
                info.bmiHeader.biBitCount = 32;
                info.bmiHeader.biCompression = BI_RGB;
                bitmap = dc ? CreateDIBSection(dc, &info, DIB_RGB_COLORS, &memory, nullptr, 0)
                            : nullptr;
                if (!bitmap || !memory) {
                    if (bitmap)
                        DeleteObject(bitmap);
                    if (dc)
                        DeleteDC(dc);
                    dc = nullptr;
                    bitmap = nullptr;
                    throw Error("HTML_RENDER_UNAVAILABLE", "Cannot allocate the print raster",
                                false, false);
                }
                previous = SelectObject(dc, bitmap);
                std::memset(memory, 255, static_cast<std::size_t>(w) * h * 4);
            }
            ~Target() {
                if (dc && previous)
                    SelectObject(dc, previous);
                if (bitmap)
                    DeleteObject(bitmap);
                if (dc)
                    DeleteDC(dc);
            }
            Target(const Target &) = delete;
            Target &operator=(const Target &) = delete;
        };
        Target target(width, height);
        auto dc = target.dc;
        auto memory = target.memory;
        // The body element carries the page design; the engine paints it into our raster.
        Ptr<IHTMLElementRender> render;
        HRESULT painted = page->QueryInterface(ElementRenderInterface, out(render));
        if (SUCCEEDED(painted) && render)
            painted = render->DrawToDC(dc);
        bool ok = SUCCEEDED(painted) && render;
        std::vector<unsigned char> bits;
        if (ok) {
            GdiFlush();
            bits.assign(static_cast<std::size_t>(width / 8) * height, 0);
            auto pixels = static_cast<unsigned char *>(memory);
            for (int y = 0; y < height; ++y) {
                for (int x = 0; x < width; ++x) {
                    auto i = (static_cast<std::size_t>(y) * width + x) * 4;
                    if ((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3 < 160) {
                        bits[static_cast<std::size_t>(y) * (width / 8) + x / 8] |=
                            static_cast<unsigned char>(0x80 >> (x % 8));
                    }
                }
            }
        }
        // Hand the control back to the engine before it closes itself.
        object->Close(OLECLOSE_NOSAVE);
        detach.object = nullptr;
        object->SetClientSite(nullptr);
        if (!ok) {
            throw Error("HTML_RENDER_UNAVAILABLE", "The HTML engine could not paint the page",
                        false, false);
        }
        rows = finish_rows(std::move(bits), width, height, HtmlHead);
    } catch (const Error &) {
        throw;
    } catch (const std::exception &e) {
        throw Error("HTML_RENDER_UNAVAILABLE",
                    std::string("The HTML page could not be rendered: ") + e.what(), false, false);
    }
    return rows;
}
} // namespace mv
