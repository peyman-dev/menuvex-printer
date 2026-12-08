# ESC/POS and Persian rendering

For semantic `invoice`/`receipt` documents the backend owns byte generation. The website can instead send its own finished document — `page` (an image) or `escpos` (its own ESC/POS bytes, forwarded verbatim) — and the agent then only transports it, so LAN and USB print the same receipt. Raw byte injection into the semantic documents is still rejected. Rust encoder supports initialize, ASCII text, bold, alignment, font size, line/feed, cut, QR Model 2, Code128 subset B, fixed-width ASCII tables, monochrome raster and drawer pulse. These are internal Rust APIs; only rendered semantic documents are remotely available in v1.

Persian pipeline:

```text
UTF-8 semantic lines
 → cosmic-text font layout
 → rustybuzz Arabic shaping + Unicode BiDi/line breaking
 → Swash glyph rasterization
 → alpha threshold into 1-bit monochrome bitmap
 → GS v 0 raster stripes (≤128 rows each)
 → feed + optional cut
```

Noto Sans Arabic Regular is embedded, including SIL Open Font License in `src-tauri/assets/OFL-NotoSansArabic.txt`. Asset was obtained from `@expo-google-fonts/noto-sans-arabic@0.4.3`, regular TTF, unmodified; use a reviewed font update process. Selected local system fonts may be used by profile name, never by PWA-supplied filesystem paths. Missing family/glyphs produce `FONT_UNAVAILABLE` / `FONT_GLYPH_MISSING` instead of silently outputting tofu.

The renderer wraps to actual dot width and limits output to 4096 rows. It thresholds alpha at 100 (out of 255); it is not grayscale photography dithering. Paper mm is metadata, width dots controls output. Text scale uses pixels; no native Persian codepage is required. Mixed Persian/Latin numbers and punctuation must pass visual hardware acceptance.

## Page documents (the website's own design)

A `page` document bypasses this text pipeline entirely: `png` is the page the PWA rendered at the
printer's `widthDots` and it is printed as received (WIC decode on Legacy, `png` crate on the modern
agent), so the paper looks exactly like the website. Nothing is re-planned, re-wrapped or rescaled:
a width mismatch fails with `PAGE_SIZE_MISMATCH`, only blank edge rows are trimmed, and 32 blank
rows plus the configured cut are appended. `html` (Legacy only) is the same page as markup, laid out
by the installed MSIE engine when the image cannot be decoded. See
[Protocol](protocol.md#printing-the-page-the-website-shows).

## Raw documents (the website's own ESC/POS)

An `escpos` document is forwarded byte for byte: `commands` then the decoded base64 `data`, with no
initialize, feed or cut added, no font substitution and no re-rendering. The decoded stream must
start with a recognized ESC/POS command and stay within 1 MiB; otherwise the job fails with
`RAW_ESC_POS_INVALID` / `RAW_PAYLOAD_TOO_LARGE` and nothing is sent to the printer. This is how a
site that already prints to a LAN printer over 9100 keeps **exactly** the same receipt on a USB or
Windows-queue printer: same bytes, same design, no agent template in between. See
[Protocol](protocol.md#printing-exactly-the-bytes-the-website-already-prints).

## Printed design

`src-tauri/src/print/layout.rs` turns a semantic document into drawing instructions; `print/mod.rs` paints them. Invoices follow the MenuVex app invoice template (deliberately **without** the logo), read right to left:

- Centered header: store name 32% larger and emboldened, then the optional `address` and `تلفن: <phone>` lines at 84%.
- A bold slip row between two rules: `title` (default `فاکتور فروش`) on the right, `فیش <orderNumber>` on the left.
- Optional label/value rows (`تاریخ`, `وضعیت`, `نوع سفارش`, `میز`): label on the **right** margin, value on the **left** margin. Rows appear only when the adapter supplied the field.
- Items on 80 mm paper (≥ 464 printable dots) print as a four column table — `شرح کالا | تعداد | قیمت واحد | جمع` — with a 84% bold header; the description column wraps inside its own column. On 58 mm paper the four columns cannot fit, so each item prints as a `name | line amount` row plus a `quantity × unit price` detail line when the quantity is greater than one.
- Counters after the items: `تعداد اقلام` (the number of item lines) and, only when the adapter sent `subtotal`, `جمع اقلام`.
- The payable row `مبلغ قابل پرداخت` is 20% larger and emboldened. When the adapter sent `currency` (e.g. `تومان`), it is appended to amounts; the agent never invents a currency word.
- An optional `note` prints centered between two **dashed** pixel rules, like the app's note frame.
- The optional `footer` is centered and bold; `POWERED BY MENUVEX.IR` closes every invoice at 66% size, exactly like the app template.
- Amounts and counters are shown in Persian digits with ASCII thousands separators (`240000` → `۲۴۰,۰۰۰`) for readability only. The value is never converted, rounded or recalculated; `total`, `subtotal` and the per-item `quantity × unitPrice` products remain whatever the business adapter supplied.
- Separators are drawn as **pixels** (2 dots at the default font size), never as a font glyph, so the design cannot depend on a character the bundled font may not have. The previous design printed `────────────────` (U+2500), which is absent from Noto Sans Arabic and reached the paper as tofu boxes or, on printers without a fallback, as blank.
- `receipt` lines are printed as given, each hanging on the margin of its own writing direction (Persian right, Latin/number left) — identical to the Legacy Windows renderer, so the same document looks the same on both agents.
- A 2% side margin (2–24 dots) keeps text off the mechanism edges; the printable width is reduced by it.
- Lines that do not fit one row keep both values: the row is stacked into two aligned lines instead of overflowing or clipping.

Font size in the printer profile is the **base** size of the body text in dots; the design scales it by fixed percentages above. Changing the base size therefore rescales the whole design proportionally. Font/cosmic-text upgrades and design changes can alter line wrapping: treat them as output compatibility changes.

Reference sheets (previous design on the left, current design on the right), generated by the tool below:

![Invoice before and after](receipt-design/invoice-compare.png)

![Kitchen ticket before and after](receipt-design/kitchen-compare.png)

## Reviewing the design without hardware

`tools/receipt-preview/preview.py` mirrors this layout (and the previous one, for comparison) with HarfBuzz and the **same bundled font**, and writes 1-bit PNG previews plus the `*-compare.png` sheets above:

```sh
python3 -m pip install uharfbuzz freetype-py pillow
npm run preview:receipt                     # or: python3 tools/receipt-preview/preview.py
npm run preview:receipt -- --width 384      # 58mm paper
```

It asserts the invariants above before rendering: money grouping, planner labels/sizes, every planned character having a glyph in the bundled font (the U+2500 regression is covered by a negative check) and the 4096 row limit. The CI recipe (`docs/ci/checks.yml`, still an inert template until a maintainer with workflow write permission activates it) runs it and uploads the previews as the `Receipt-Design-Preview` artifact, because a passing raster test only proves the bytes are well formed, not that the design is right. The preview remains an approximation: hardware acceptance on the real model is still required.

Encoder and design-planner tests assert initialization/control sequences, raster header/size validation and the layout rules above. Full render hardware/screenshot baselines must be added after native compilation is available; the current live test checks actual encoding/transport handoff, not visual typography quality. The committed `docs/receipt-design/` sheets are design references produced by the preview tool, not hardware captures.

Cash drawer is internal-only, fixed conservative example pulse (pin 0, on/off timings). It is **not** called by invoice/test documents. Exposing drawer, arbitrary raster images or QR semantic elements requires an explicit versioned schema and device authorization review.
