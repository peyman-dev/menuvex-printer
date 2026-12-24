#include "html.hpp"
#include "platform.hpp"
#include <objbase.h>
#include <oleauto.h>
#include <mshtml.h>
#include <wincodec.h>

// The PWA already owns the paper design: it sends the finished page as a PNG (or, when the old
// browser cannot produce an image at all, the same page as HTML). This module only turns those
// bytes into the printer's dot grid. It never re-creates an invoice from semantic fields, never
// wraps the page in a template of its own, and never rescales a supplied PNG, so the paper looks
// exactly like the page the cashier saw on screen.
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

struct MemoryStream : IStream {
    const std::vector<unsigned char> &data;
    ULARGE_INTEGER position{};
    explicit MemoryStream(const std::vector<unsigned char> &d) : data(d) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void **out) override {
        if (!out)
            return E_POINTER;
        if (id == IID_IUnknown || id == IID_IStream || id == IID_ISequentialStream) {
            *out = static_cast<IStream *>(this);
            AddRef();
            return S_OK;
        }
        *out = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return 2; } // owned by the stack frame
    ULONG STDMETHODCALLTYPE Release() override { return 1; }
    HRESULT STDMETHODCALLTYPE Read(void *buffer, ULONG count, ULONG *read) override {
        auto available = position.QuadPart < data.size() ? data.size() - position.QuadPart : 0;
        auto n = static_cast<ULONG>(std::min<ULONGLONG>(count, available));
        if (n)
            std::memcpy(buffer, data.data() + position.QuadPart, n);
        if (read)
            *read = n;
        position.QuadPart += n;
        return n == count ? S_OK : S_FALSE;
    }
    HRESULT STDMETHODCALLTYPE Write(const void *, ULONG, ULONG *) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE Seek(LARGE_INTEGER move, DWORD origin, ULARGE_INTEGER *next) override {
        LONGLONG base = origin == STREAM_SEEK_SET
                            ? 0
                            : origin == STREAM_SEEK_CUR
                                  ? static_cast<LONGLONG>(position.QuadPart)
                                  : static_cast<LONGLONG>(data.size());
        auto target = base + move.QuadPart;
        if (target < 0 || target > static_cast<LONGLONG>(data.size()))
            return STG_E_INVALIDFUNCTION;
        position.QuadPart = static_cast<ULONGLONG>(target);
        if (next)
            *next = position;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE SetSize(ULARGE_INTEGER) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE CopyTo(IStream *, ULARGE_INTEGER, ULARGE_INTEGER *,
                                     ULARGE_INTEGER *) override {
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE Commit(DWORD) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE Revert() override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE LockRegion(ULARGE_INTEGER, ULARGE_INTEGER, DWORD) override {
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE UnlockRegion(ULARGE_INTEGER, ULARGE_INTEGER, DWORD) override {
        return E_NOTIMPL;
    }
    HRESULT STDMETHODCALLTYPE Stat(STATSTG *stat, DWORD flags) override {
        if (!stat)
            return E_POINTER;
        std::memset(stat, 0, sizeof(*stat));
        stat->type = STGTY_STREAM;
        stat->cbSize.QuadPart = data.size();
        if (!(flags & STATFLAG_NONAME))
            return E_NOTIMPL; // the decoder never asks for a name
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Clone(IStream **) override { return E_NOTIMPL; }
};

/// A 32-bit top-down DIB the decoder can paint into; negative height keeps row 0 at the top so the
/// bytes below are already in printer row order.
struct Surface {
    int width = 0, height = 0;
    HDC dc = nullptr;
    HBITMAP bitmap = nullptr;
    HGDIOBJ previous = nullptr;
    void *pixels = nullptr;
    ~Surface() {
        if (dc && previous)
            SelectObject(dc, previous);
        if (bitmap)
            DeleteObject(bitmap);
        if (dc)
            DeleteDC(dc);
    }
    void create(int w, int h) {
        width = w;
        height = h;
        dc = CreateCompatibleDC(nullptr);
        BITMAPINFO info{};
        info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        info.bmiHeader.biWidth = w;
        info.bmiHeader.biHeight = -h;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB;
        bitmap = dc ? CreateDIBSection(dc, &info, DIB_RGB_COLORS, &pixels, nullptr, 0) : nullptr;
        if (!bitmap || !pixels)
            throw Error("HTML_RENDER_UNAVAILABLE", "Cannot allocate the print raster", true, false);
        previous = SelectObject(dc, bitmap);
        std::memset(pixels, 255, static_cast<std::size_t>(w) * h * 4);
    }
};

template <class T> void **out(Ptr<T> &target) {
    target.reset();
    return reinterpret_cast<void **>(target.put());
}

/// Exact-pixel decode. A PWA page is never stretched: a mismatched width is reported so the caller
/// can use the HTML fallback instead of printing a resampled (visibly different) receipt.
bool image_rows(const std::vector<unsigned char> &bytes, int width, std::vector<unsigned char> &rows,
                int &height) {
    Com com;
    IWICImagingFactory *factory_raw = nullptr;
    if (FAILED(
            CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                             IID_IWICImagingFactory, reinterpret_cast<void **>(&factory_raw)))) {
        return false;
    }
    Ptr<IWICImagingFactory> factory(factory_raw);
    MemoryStream stream(bytes);
    IWICBitmapDecoder *decoder_raw = nullptr;
    if (FAILED(factory->CreateDecoderFromStream(&stream, nullptr, WICDecodeMetadataCacheOnDemand,
                                                &decoder_raw))) {
        return false;
    }
    Ptr<IWICBitmapDecoder> decoder(decoder_raw);
    IWICBitmapFrameDecode *frame_raw = nullptr;
    if (FAILED(decoder->GetFrame(0, &frame_raw)))
        return false;
    Ptr<IWICBitmapFrameDecode> frame(frame_raw);
    UINT w = 0, h = 0;
    if (FAILED(frame->GetSize(&w, &h)) || static_cast<int>(w) != width || h == 0 || h > 60000)
        return false;
    IWICFormatConverter *converter_raw = nullptr;
    if (FAILED(factory->CreateFormatConverter(&converter_raw)))
        return false;
    Ptr<IWICFormatConverter> converter(converter_raw);
    if (
        FAILED(
            converter->Initialize(frame.get(), GUID_WICPixelFormat32bppBGR, WICBitmapDitherTypeNone,
                                  nullptr, 0.0, WICBitmapPaletteTypeCustom))) {
        return false;
    }
    Surface surface;
    surface.create(width, static_cast<int>(h));
    if (FAILED(converter->CopyPixels(nullptr, static_cast<UINT>(width) * 4,
                                     static_cast<UINT>(width) * 4 * h,
                                     static_cast<BYTE *>(surface.pixels)))) {
        return false;
    }
    GdiFlush();
    height = static_cast<int>(h);
    rows.resize(static_cast<std::size_t>(width / 8) * static_cast<std::size_t>(height));
    auto pixels = static_cast<const unsigned char *>(surface.pixels);
    for (int y = 0; y < height; ++y) {
        for (int x = 0; x < width; ++x) {
            auto i = (static_cast<std::size_t>(y) * width + x) * 4;
            // Anything clearly darker than paper becomes a dot. A light-grey design element stays
            // white, which is what these single-level printers print anyway.
            if ((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3 < 160) {
                rows[static_cast<std::size_t>(y) * (width / 8) + x / 8] |=
                    static_cast<unsigned char>(0x80 >> (x % 8));
            }
        }
    }
    return true;
}

} // namespace

/// Drop blank rows above and below the page so the receipt does not start with half a paper roll of
/// blank space and the cutter is not fed past the design.
std::vector<unsigned char> finish_rows(std::vector<unsigned char> rows, int width, int height,
                                       int first) {
    const std::size_t stride = static_cast<std::size_t>(width) / 8;
    auto blank = [&](int y) {
        auto p = rows.begin() + static_cast<std::ptrdiff_t>(y * stride);
        for (std::size_t i = 0; i < stride; ++i)
            if (p[i])
                return false;
        return true;
    };
    int top = std::min(first, height), bottom = height;
    while (top < bottom && blank(top))
        ++top;
    while (bottom > top && blank(bottom - 1))
        --bottom;
    if (top >= bottom)
        return {};
    if (top != 0)
        rows.erase(rows.begin(), rows.begin() + static_cast<std::ptrdiff_t>(top * stride));
    rows.resize(static_cast<std::size_t>((bottom - top) * stride));
    height = bottom - top;
    // The raster command of the ESC/POS encoder limits one document to 4096 rows.
    const int room = 4096 - HtmlTail;
    if (height > room) {
        rows.resize(static_cast<std::size_t>(room) * (width / 8));
        height = room;
    }
    rows.resize(rows.size() + static_cast<std::size_t>(HtmlTail) * (width / 8), 0);
    return rows;
}

std::vector<unsigned char> raster_from_image(const std::vector<unsigned char> &bytes, int width) {
    if (bytes.empty() || width < 128 || width > 832 || width % 8 != 0)
        return {};
    std::vector<unsigned char> rows;
    int height = 0;
    if (!image_rows(bytes, width, rows, height))
        return {};
    return finish_rows(std::move(rows), width, height, HtmlHead);
}
} // namespace mv
