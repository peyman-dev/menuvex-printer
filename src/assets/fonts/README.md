# MenuVex Hub typography assets

The product-owner font files are not present in this checkout yet. Add the supplied files here; do not create or rename weights to imply a face that the font does not contain.

The UI uses the centralized `MenuVexCustom` family from `tailwind.config.cjs` and disables synthetic weights (`font-synthesis: none`). The local Settings font manager can import WOFF2, WOFF, or TTF files into the app's private data directory and attach only the selected real weight (400, 500, 600, or 700). When a project-bundled font is supplied, inspect its metadata first (for example with fonttools/`fc-scan`) and add `@font-face` declarations to `src/styles/app.css` using the actual weight/style and the best available source format. Keep the bundled Noto Sans Arabic face as a fallback until Persian/Arabic glyph coverage of the supplied family is verified.
