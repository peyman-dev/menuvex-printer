//! Semantic document → monochrome raster → ESC/POS bytes.
//!
//! Persian text is shaped with cosmic-text (rustybuzz BiDi/Arabic shaping + Swash rasterization)
//! and the *design* comes from [`layout`]: right margin for Persian, left margin for amounts,
//! emphasised header/total and pixel separators. Font selection is local-only.
use cosmic_text::{Attrs, Buffer, Color, Family, FontSystem, Metrics, Shaping, SwashCache, Wrap};
use crate::{
    error::{ AgentError, Result },
    printers::Printer,
    protocol::{ Document, MAX_PAGE_PNG },
};
use base64::Engine as _;
use layout::{ Align, Cell, Item, Line };
pub mod escpos;
pub mod layout;
pub mod queue;
/// Alpha coverage (of 255) above which a pixel becomes a black dot.
const INK: u8 = 100;
/// Brightness (of 255) below which an opaque page-image pixel becomes a black dot. A page PNG is
/// the PWA's own design, already monochrome or near-monochrome at the printer's dot width.
const PAGE_INK: u32 = 160;
/// Blank rows left under the page so the cutter and the last line of the design stay readable.
const PAGE_TAIL: u16 = 32;
/// Row limit of one raster document (`docs/protocol.md`).
const MAX_ROWS: u16 = 4096;
/// Baseline-to-baseline distance as a multiple of the font size.
const LEADING: f32 = 1.45;
/// Rustybuzz shaping + Unicode BiDi + Swash rasterization. Font selection is local-only.
pub struct Renderer {
    fonts: FontSystem,
    cache: SwashCache,
}
impl Default for Renderer {
    fn default() -> Self {
        {
            let mut fonts = FontSystem::new();
            fonts
                .db_mut()
                .load_font_data(include_bytes!("../../assets/NotoSansArabic-Regular.ttf").to_vec());
            Self { fonts, cache: SwashCache::new() }
        }
    }
}
/// Monochrome paper under construction. Rows are added as the design is drawn.
struct Paper {
    width: u16,
    stride: usize,
    margin: u16,
    bits: Vec<u8>,
    height: u16,
    y: f32,
}
impl Paper {
    fn new(width: u16) -> Self {
        Self {
            width,
            stride: (width as usize).div_ceil(8),
            margin: (((width as f32) * 0.02).round() as u16).clamp(2, 24),
            bits: Vec::new(),
            height: 0,
            y: 2.0,
        }
    }
    /// Printable width between both margins.
    fn usable(&self) -> u16 {
        self.width - self.margin * 2
    }
    fn used(&self) -> u16 {
        (self.y.ceil() as u16).max(1)
    }
    fn ensure(&mut self, rows: u16) {
        if rows > self.height {
            self.height = rows.min(MAX_ROWS);
            self.bits.resize(self.stride * self.height as usize, 0);
        }
    }
    fn space(&mut self, dots: u16) {
        self.y += dots as f32;
    }
    /// Separator drawn as real pixels, so the design never depends on a font having `─`.
    fn rule(&mut self, thickness: u16) {
        self.separator(thickness, None);
    }
    /// Dashed separator (note frame of the app template), drawn as pixels.
    fn dashed(&mut self, thickness: u16) {
        self.separator(thickness, Some((8, 5)));
    }
    fn separator(&mut self, thickness: u16, dash: Option<(u16, u16)>) {
        self.y += 3.0;
        let top = self.y.round() as u16;
        let bottom = top.saturating_add(thickness).min(MAX_ROWS);
        self.ensure(bottom);
        let stride = self.stride;
        for row in top..bottom {
            for x in self.margin..(self.width - self.margin) {
                if let Some((on, off)) = dash {
                    if (x - self.margin) % (on + off) >= on {
                        continue;
                    }
                }
                self.bits[row as usize * stride + x as usize / 8] |= 0x80u8 >> ((x as usize % 8) as u8);
            }
        }
        self.y = bottom as f32 + 3.0;
    }
}
/// Alignment offset of the layout run that owns pixel row `y`.
fn band_offset(y: i32, bands: &[(i32, i32, i32)]) -> i32 {
    let mut fallback = bands[0].2;
    let mut distance = i32::MAX;
    for &(top, bottom, x) in bands {
        if y >= top && y < bottom {
            return x;
        }
        let gap = if y < top { top - y } else { y - bottom + 1 };
        if gap < distance {
            distance = gap;
            fallback = x;
        }
    }
    fallback
}
impl Renderer {
    pub fn encode(&mut self, p: &Printer, doc: &Document) -> Result<Vec<u8>> {
        p.validate()?;
        doc.validate()?;
        // A page document is the front end's own design: print that page, do not re-lay it out.
        if let Document::Page { png, html } = doc {
            return self.encode_page(p, png, html);
        }
        // Raw ESC/POS from the website is forwarded byte-for-byte. The agent must not re-render it,
        // substitute a font, or append its own initialize/feed/cut: for this document the website
        // is the sole source of truth for the printed design, exactly as on the LAN/9100 path.
        if matches!(doc, Document::Escpos { .. }) {
            return doc.escpos_bytes();
        }
        if
            !self.fonts
                .db()
                .faces()
                .any(|f| f.families.iter().any(|(name, _)| name == &p.font_family))
        {
            return Err(
                AgentError::new(
                    "FONT_UNAVAILABLE",
                    "Install the configured font, e.g. Noto Sans Arabic, before printing"
                )
            );
        }
        let attrs = Attrs::new().family(Family::Name(&p.font_family));
        let mut paper = Paper::new(p.width_dots);
        for item in layout::plan(doc, p.font_size, p.width_dots) {
            match item {
                Item::Text(line) => self.text(&attrs, &mut paper, &line)?,
                Item::Row { right, left, size, bold } =>
                    self.row(&attrs, &mut paper, &right, &left, size, bold)?,
                Item::Cells { cells, size, bold } =>
                    self.cells(&attrs, &mut paper, &cells, size, bold)?,
                Item::Rule => paper.rule((p.font_size / 12).max(1)),
                Item::Dashed => paper.dashed((p.font_size / 12).max(1)),
                Item::Space(dots) => paper.space(dots),
            }
        }
        let height = paper.used();
        if height > MAX_ROWS {
            return Err(
                AgentError::new(
                    "INVALID_JOB",
                    "Rendered document exceeds 4096 rows; split the receipt"
                )
            );
        }
        paper.ensure(height);
        let mut encoder = escpos::Encoder::default();
        encoder.initialize();
        encoder.raster(p.width_dots, height, &paper.bits[..paper.stride * height as usize])?;
        encoder.feed(3);
        if p.cut {
            encoder.cut();
        }
        Ok(encoder.0)
    }
    /// Print the exact page the PWA rendered. The image is never re-scaled, re-wrapped or padded
    /// with locally invented text: only blank edge rows are trimmed and a small feed plus the
    /// configured cut are added, so the paper matches the website pixel for pixel.
    fn encode_page(&mut self, p: &Printer, png: &str, _html: &str) -> Result<Vec<u8>> {
        if png.trim().is_empty() {
            return Err(
                AgentError::new(
                    "PAGE_RENDER_UNAVAILABLE",
                    "This agent prints a page document from its PNG image. Send page.png, or send raw ESC/POS on this printer."
                )
            );
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(png.trim())
            .map_err(|_| AgentError::new("INVALID_JOB", "Page image is not valid base64"))?;
        if bytes.len() > MAX_PAGE_PNG {
            return Err(AgentError::new("INVALID_JOB", "Page image is too large"));
        }
        let image = png::Decoder::new(std::io::Cursor::new(bytes)).read_info().map_err(|_| {
            AgentError::new("PAGE_IMAGE_UNREADABLE", "Cannot decode the page image")
        })?;
        let info = image.info().clone();
        let width = info.width as usize;
        if width != p.width_dots as usize || width < 128 || width > 832 || width % 8 != 0 {
            return Err(
                AgentError::new(
                    "PAGE_SIZE_MISMATCH",
                    "Page image width must equal the printer's dot width; a received page is never rescaled."
                )
            );
        }
        let stride = width / 8;
        let mut rows = png_rows(image)?;
        if rows.len() != stride * info.height as usize {
            return Err(AgentError::new("PAGE_IMAGE_UNREADABLE", "Page image is incomplete"));
        }
        // Trim blank rows at the edges, then bound to the raster limit (4096 rows) and feed.
        let blank = |row: &[u8]| row.iter().all(|b| *b == 0);
        let mut top = 0;
        let mut bottom = rows.len() / stride;
        while top < bottom && blank(&rows[top * stride..(top + 1) * stride]) {
            top += 1;
        }
        while bottom > top && bottom > 0 && blank(&rows[(bottom - 1) * stride..bottom * stride]) {
            bottom -= 1;
        }
        if top >= bottom {
            return Err(AgentError::new("INVALID_JOB", "Page image is empty"));
        }
        let room = (MAX_ROWS - PAGE_TAIL) as usize;
        let height = (bottom - top).min(room);
        let mut paper = rows[top * stride..(top + height) * stride].to_vec();
        rows.clear();
        paper.resize(paper.len() + PAGE_TAIL as usize * stride, 0);
        let mut encoder = escpos::Encoder::default();
        encoder.initialize();
        encoder.raster(p.width_dots, height as u16 + PAGE_TAIL, &paper)?;
        encoder.feed(3);
        if p.cut {
            encoder.cut();
        }
        Ok(encoder.0)
    }
    fn text(&mut self, attrs: &Attrs, paper: &mut Paper, line: &Line) -> Result<()> {
        if line.text.trim().is_empty() {
            paper.space(line.size / 2);
            return Ok(());
        }
        self.draw(attrs, paper, &line.text, line.size, line.align, line.bold)
    }
    /// One item row: description on the right margin, amount on the left margin. Too wide cells
    /// keep both values but stack them on two rows.
    fn row(
        &mut self,
        attrs: &Attrs,
        paper: &mut Paper,
        right: &str,
        left: &str,
        size: u16,
        bold: bool
    ) -> Result<()> {
        if left.is_empty() {
            return self.draw(attrs, paper, right, size, Align::Right, bold);
        }
        let gap = ((size as f32) * 0.75).round() as u16;
        let right_width = self.measure(attrs, right, size)?;
        let left_width = self.measure(attrs, left, size)?;
        if right_width + left_width + (gap as f32) <= (paper.usable() as f32) {
            let top = paper.y;
            self.draw(attrs, paper, right, size, Align::Right, bold)?;
            let after_right = paper.y;
            paper.y = top;
            self.draw(attrs, paper, left, size, Align::Left, bold)?;
            paper.y = paper.y.max(after_right);
            Ok(())
        } else {
            self.draw(attrs, paper, right, size, Align::Right, bold)?;
            self.draw(attrs, paper, left, size, Align::Left, bold)
        }
    }
    /// One table row. Cells are laid out right-to-left (the first cell owns the rightmost
    /// column); each cell wraps inside its own column and the row advances by the tallest cell.
    fn cells(
        &mut self,
        attrs: &Attrs,
        paper: &mut Paper,
        cells: &[Cell],
        size: u16,
        bold: bool
    ) -> Result<()> {
        if cells.is_empty() {
            return Ok(());
        }
        let gutter = ((size as f32) / 3.0).max(4.0);
        let weight_sum: f32 = cells
            .iter()
            .map(|c| c.weight.max(1) as f32)
            .sum();
        let usable = (paper.usable() as f32) - gutter * ((cells.len() - 1) as f32);
        if usable < cells.len() as f32 {
            // Degenerate narrow paper: stack the cells instead of overlapping columns.
            for cell in cells {
                self.draw(attrs, paper, &cell.text, size, cell.align, bold)?;
            }
            return Ok(());
        }
        let top = paper.y;
        let mut bottom = paper.y;
        let mut right = (paper.width - paper.margin) as f32;
        for cell in cells {
            let width = usable * (cell.weight.max(1) as f32) / weight_sum;
            let left = right - width;
            paper.y = top;
            self.draw_bounded(attrs, paper, &cell.text, size, cell.align, bold, left, right)?;
            bottom = bottom.max(paper.y);
            right = left - gutter;
        }
        paper.y = bottom;
        Ok(())
    }
    /// Natural width of `text` when it is not wrapped by the paper width.
    fn measure(&mut self, attrs: &Attrs, text: &str, size: u16) -> Result<f32> {
        let metrics = Metrics::new(size as f32, (size as f32) * LEADING);
        let mut buffer = Buffer::new(&mut self.fonts, metrics);
        let mut b = buffer.borrow_with(&mut self.fonts);
        b.set_wrap(Wrap::WordOrGlyph);
        b.set_size(None, None);
        b.set_text(text, attrs, Shaping::Advanced);
        b.shape_until_scroll(true);
        let mut width = 0f32;
        for run in b.layout_runs() {
            width = width.max(run.line_w);
        }
        Ok(width)
    }
    /// Shape one block and paint it at the current cursor over the full printable width.
    fn draw(
        &mut self,
        attrs: &Attrs,
        paper: &mut Paper,
        text: &str,
        size: u16,
        align: Align,
        bold: bool
    ) -> Result<()> {
        let left = paper.margin as f32;
        let right = (paper.width - paper.margin) as f32;
        self.draw_bounded(attrs, paper, text, size, align, bold, left, right)
    }
    /// Shape one block and paint it between the `left_edge`/`right_edge` column bounds at the
    /// current cursor, then advance the cursor.
    #[allow(clippy::too_many_arguments)]
    fn draw_bounded(
        &mut self,
        attrs: &Attrs,
        paper: &mut Paper,
        text: &str,
        size: u16,
        align: Align,
        bold: bool,
        left_edge: f32,
        right_edge: f32
    ) -> Result<()> {
        let metrics = Metrics::new(size as f32, (size as f32) * LEADING);
        let mut buffer = Buffer::new(&mut self.fonts, metrics);
        let mut b = buffer.borrow_with(&mut self.fonts);
        b.set_wrap(Wrap::WordOrGlyph);
        b.set_size(Some((right_edge - left_edge).max(1.0)), None);
        b.set_text(text, attrs, Shaping::Advanced);
        b.shape_until_scroll(true);
        let mut bands: Vec<(i32, i32, i32)> = Vec::new();
        let mut block_height = 0f32;
        for run in b.layout_runs() {
            if run.glyphs.iter().any(|glyph| glyph.glyph_id == 0) {
                return Err(
                    AgentError::new(
                        "FONT_GLYPH_MISSING",
                        "Configured fonts cannot render this document"
                    )
                );
            }
            let x = match align {
                Align::Right => (right_edge - run.line_w).max(left_edge),
                Align::Center => ((left_edge + right_edge - run.line_w) / 2.0).max(left_edge),
                Align::Left => left_edge,
            };
            bands.push((
                run.line_top as i32,
                (run.line_top + run.line_height).ceil() as i32,
                x.round() as i32,
            ));
            block_height = block_height.max(run.line_top + run.line_height);
        }
        if bands.is_empty() {
            paper.space(size);
            return Ok(());
        }
        let top = paper.y.round() as i32;
        paper.y += block_height;
        let needed = paper.y.ceil() as u16;
        paper.ensure(needed);
        let width = paper.width as i32;
        let rows = paper.height as i32;
        let stride = paper.stride;
        let bits = &mut paper.bits;
        b.draw(&mut self.cache, Color::rgb(0, 0, 0), |x, y, _w, _h, color| {
            if color.a() < INK {
                return;
            }
            let dx = band_offset(y, &bands);
            let py = y + top;
            if py < 0 || py >= rows {
                return;
            }
            for shift in 0..=if bold { 1 } else { 0 } {
                let px = x + dx + shift;
                if px < 0 || px >= width {
                    continue;
                }
                bits[py as usize * stride + px as usize / 8] |= 0x80u8 >> ((px as usize % 8) as u8);
            }
        });
        Ok(())
    }
}

/// Decode a page PNG into 1-bit rows in printer order: one bit per dot, most significant bit
/// first, `width / 8` bytes per row. Fully transparent pixels are paper white. Only the first
/// frame is printed.
fn png_rows(mut image: png::Reader<std::io::Cursor<Vec<u8>>>) -> Result<Vec<u8>> {
    let info = image.info().clone();
    let width = info.width as usize;
    if width == 0 || width % 8 != 0 {
        return Err(AgentError::new("INVALID_JOB", "Page image width must be a multiple of 8"));
    }
    let stride = width / 8;
    let mut buffer = vec![0u8; image.output_buffer_size()];
    let frame = image
        .next_frame(&mut buffer)
        .map_err(|e| {
            AgentError::new(
                "PAGE_IMAGE_UNREADABLE",
                &format!("Cannot decode the page image: {e}"),
            )
        })?;
    let channels = match frame.color_type {
        png::ColorType::Rgba => 4usize,
        png::ColorType::Rgb => 3,
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Indexed => {
            return Err(
                AgentError::new(
                    "PAGE_IMAGE_UNREADABLE",
                    "Indexed PNG pages are not supported; render RGBA",
                )
            )
        }
    };
    let line_size = frame.line_size;
    let rows_count = frame.height as usize;
    let mut rows = Vec::with_capacity(stride * rows_count);
    for y in 0..rows_count {
        let line = &buffer[y * line_size..y * line_size + width * channels];
        let mut packed = vec![0u8; stride];
        for x in 0..width {
            let pixel = &line[x * channels..(x + 1) * channels];
            let (luminance, alpha) = match channels {
                1 => (pixel[0] as u32, 255),
                2 => (pixel[0] as u32, pixel[1] as u32),
                3 => (luminance(pixel[0], pixel[1], pixel[2]), 255),
                _ => (luminance(pixel[0], pixel[1], pixel[2]), pixel[3] as u32),
            };
            if alpha >= 128 && luminance < PAGE_INK {
                packed[x / 8] |= 0x80u8 >> ((x % 8) as u8);
            }
        }
        rows.extend_from_slice(&packed);
    }
    Ok(rows)
}

/// Perceived brightness of an RGB pixel (`PAGE_INK` threshold is applied by the caller).
fn luminance(r: u8, g: u8, b: u8) -> u32 {
    ((r as u32) * 299 + (g as u32) * 587 + (b as u32) * 114) / 1000
}

#[cfg(test)]
mod page_tests {
    use super::*;
    use crate::printers::{ Connection, Printer };

    /// Render an RGBA PNG whose top `ink_rows` rows are solid black and the rest white.
    fn page_png(width: u32, height: u32, ink_rows: u32) -> String {
        let mut raw = Vec::new();
        for y in 0..height {
            // The encoder adds PNG row filters; its input is unfiltered RGBA pixels.
            for _ in 0..width {
                if y < ink_rows {
                    raw.extend_from_slice(&[0, 0, 0, 255]);
                } else {
                    raw.extend_from_slice(&[255, 255, 255, 255]);
                }
            }
        }
        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, width, height);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder.write_header().unwrap().write_image_data(&raw).unwrap();
        }
        base64::engine::general_purpose::STANDARD.encode(&out)
    }

    fn printer(width_dots: u16, cut: bool) -> Printer {
        Printer {
            id: "p1".into(),
            name: "Test".into(),
            connection: Connection::Network { host: "192.168.1.50".into(), port: 9100 },
            paper_mm: 80,
            width_dots,
            copies: 1,
            cut,
            font_family: "Noto Sans Arabic".into(),
            font_size: 24,
        }
    }

    #[test]
    fn page_is_printed_as_received_and_never_rescaled() {
        let mut renderer = Renderer::default();
        // A 384 dot page on a 576 dot printer is refused instead of being stretched.
        assert_eq!(
            renderer
                .encode(
                    &printer(576, false),
                    &Document::Page { png: page_png(384, 8, 4), html: String::new() }
                )
                .unwrap_err()
                .code,
            "PAGE_SIZE_MISMATCH"
        );
        // A matching page is encoded exactly: solid rows stay solid, blank edges are trimmed.
        let bytes = renderer
            .encode(
                &printer(576, true),
                &Document::Page { png: page_png(576, 10, 4), html: String::new() }
            )
            .unwrap();
        assert_eq!(&bytes[..2], &[27, 64]);
        // GS v 0: m=0, xL/xH = 72 bytes, yL/yH = 4 printed rows + PAGE_TAIL blank rows.
        let expected_rows = 4 + PAGE_TAIL;
        assert_eq!(
            &bytes[2..10],
            &[29, 118, 48, 0, 72, 0, (expected_rows & 0xff) as u8, (expected_rows >> 8) as u8]
        );
        // The four ink rows are black; the appended PAGE_TAIL rows are blank, then feed and cut.
        assert_eq!(&bytes[10..10 + 72 * 4], &[0xffu8; 72 * 4]);
        assert!(bytes[10 + 72 * 4..10 + 72 * expected_rows as usize].iter().all(|b| *b == 0));
        assert!(bytes.ends_with(&[27, 100, 3, 29, 86, 0]));
        // Without the cutter setting no cut command is emitted.
        let plain = renderer
            .encode(
                &printer(576, false),
                &Document::Page { png: page_png(576, 10, 4), html: String::new() }
            )
            .unwrap();
        assert!(plain.ends_with(&[27, 100, 3]));
    }

    #[test]
    fn raw_documents_are_forwarded_without_rendering() {
        // The website's own ESC/POS bytes reach the transport unchanged: no initialize, no feed
        // and no cut are added, so a USB/spooler printer prints what the LAN printer printed.
        let raw = Document::Escpos { commands: vec![27, 64, 27, 97, 1], data: String::new() };
        let bytes = Renderer::default().encode(&printer(576, true), &raw).unwrap();
        assert_eq!(bytes, vec![27, 64, 27, 97, 1]);
        // A raster receipt carried as base64 is equally untouched, even when the profile would
        // otherwise add a cut.
        let raster = Document::Escpos {
            commands: Vec::new(),
            data: base64::engine::general_purpose::STANDARD.encode([29u8, 118, 48, 0, 1, 0, 1, 0, 0xff]),
        };
        assert_eq!(
            Renderer::default().encode(&printer(576, true), &raster).unwrap(),
            vec![29, 118, 48, 0, 1, 0, 1, 0, 0xff]
        );
    }

    #[test]
    fn unusable_pages_are_rejected_instead_of_inventing_output() {
        let mut renderer = Renderer::default();
        assert_eq!(
            renderer
                .encode(
                    &printer(576, false),
                    &Document::Page { png: page_png(576, 4, 0), html: String::new() }
                )
                .unwrap_err()
                .code,
            "INVALID_JOB"
        );
        assert_eq!(
            renderer
                .encode(
                    &printer(576, false),
                    &Document::Page { png: String::new(), html: "<p>x</p>".into() }
                )
                .unwrap_err()
                .code,
            "PAGE_RENDER_UNAVAILABLE"
        );
        assert_eq!(
            renderer
                .encode(
                    &printer(576, false),
                    &Document::Page { png: "not base64!!".into(), html: String::new() }
                )
                .unwrap_err()
                .code,
            "INVALID_JOB"
        );
    }
}
