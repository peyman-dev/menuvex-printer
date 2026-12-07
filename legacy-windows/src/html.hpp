#pragma once
#include "core.hpp"
#include <string>
#include <vector>
namespace mv {
/// Raster resolution: the paper is encoded in dots and a CSS pixel is one printed dot.
constexpr int HtmlDpi = 96;
/// Printable top of the paper plate inside the raster (dots); the rest is fed by ESC/POS.
constexpr int HtmlHead = 12;
/// Blank rows appended after the printed content so the cutter and the last line stay readable.
constexpr int HtmlTail = 32;

/// What the browser (or the local QR deposit) handed over for this job. Both fields are optional
/// and empty documents are rejected before a job is queued (see `document()` in core.cpp).
struct SourceRaster {
    /// PNG (preferred) or JPEG bytes of the page, already scaled to the printer's dot width by the
    /// PWA. Never rescaled here: the paper must look exactly like the PWA rendered it.
    std::vector<unsigned char> png;
    /// The same page as HTML, used by the built-in fallback renderer when `png` is empty or cannot
    /// be decoded on this PC. Scripts, remote resources and embedded binary data are refused.
    std::string html;
};

/// The page of a `page` document. Throws `INVALID_JOB` for any other document type.
SourceRaster source(const Json &doc);

/// Decode `png` (PNG or JPEG via WIC) and return rows starting at `HtmlHead`, blank rows trimmed
/// from the bottom and `HtmlTail` blank rows appended. Returns an empty vector when this Windows
/// installation cannot decode the image, so the caller can fall back to `html`.
std::vector<unsigned char> raster_from_image(const std::vector<unsigned char> &bytes, int width);

/// Built-in fallback: lay the HTML out with the installed MSHTML engine (WebBrowser control
/// trampoline, no new process/WebView2) and rasterize it at `width` dots. GDI printing never uses
/// this; it exists only for a PC whose image decoder refuses the page. Throws
/// `HTML_RENDER_UNAVAILABLE` when no HTML engine is usable either. Implemented in html_layout.cpp.
std::vector<unsigned char> raster_from_html(const std::string &html, int width);
/// Shared post-processing: drop blank rows above/below, then pad to the raster limits.
std::vector<unsigned char> finish_rows(std::vector<unsigned char> rows, int width, int height,
                                       int first);
} // namespace mv
