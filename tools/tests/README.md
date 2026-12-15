# Tests

Thirteen tests over the real page, in a real headless Chrome. No npm packages, no
fixtures step, nothing to download: each test builds the document it needs and
opens `index.html` from disk.

```bash
node --test tools/tests/pdf-to-visuals.test.mjs
```

Needs node 22+ and `google-chrome` on the path (or `CHROME=/path/to/chrome`).
The page loads pdf.js, mammoth and JSZip from a CDN on first use, so the machine
running the tests needs internet once per session. Generated documents and
screenshots land in `tools/out/tests/` (already ignored).

| # | Test | What it protects |
| --- | --- | --- |
| 1 | one-page PDF | a text PDF becomes one unit, all fourteen outputs render, the section is tied to its page |
| 2 | 25-page PDF | every page is kept, in reading order, each with its own Arabic-Indic label |
| 3 | 200-page PDF | the whole document is read past the old 26,000-character cut; the tail reaches the outputs |
| 4 | image-only PDF | a scan with no text layer is reported as a scan, never summarised as if it had text |
| 5 | zero-page PDF | an honest error, no half-built document left behind |
| 6 | corrupt PDF | refused with a clear message, and the page recovers for the next file |
| 7 | .txt and legacy .doc | refused with the list of what is supported and what to save it as |
| 8 | Arabic right-to-left DOCX | text, headings and Arabic-Indic figures survive; no bidi control characters leak in |
| 9 | text helpers and scanners | kind detection, Arabic repair, heading shape, numbers, dates, citation lookup |
| 10 | citations | only verbatim spans get a page; a paraphrase or a reordered fragment never does |
| 11 | one text-less page | a PDF page with no text (a scanned cover, a full-page figure) does not renumber the pages after it |
| 12 | text-less pages at both ends | two blank pages before the text and two after it: the numbering survives both ends, no section is attributed to a blank page, and the coverage canary still reads the last page that has text |

Tests 11 and 12 lock a bug that was found by this suite and then fixed. A PDF
page with no extractable text used to be dropped, and `buildDoc` renumbered the
pages after it, so every citation chip after such a page named the wrong page.
`buildDoc` now keeps every PDF page (Word and PowerPoint still drop empty
sections, where there is no page to point at), and `firstContentUnit` /
`lastContentUnit` keep the title, the opening lines, the closing lines and the
coverage canary on a page that really holds text.

The helpers are plain modules: `pdf.mjs` writes a PDF by hand, `zip.mjs` writes
a stored ZIP, `docx.mjs` builds a `.docx` on top of it, and `cdp.mjs` is the
Chrome DevTools session `tools/e2e.mjs` also uses.

| 13 | A4 pages | every product is laid out as A4 pages: nothing taller than its page, the same height everywhere, a header and a footer on each, page numbers 1..N per product, and one PDF page per page on export |

## Pages

A product is not one long block. After a sheet renders, `paginate()` measures
every block (a heading, a point, a quote, a table row) and moves it whole into
A4 page boxes of 794x1123 px, so nothing is ever cut in two: a table splits by
row and repeats its header, a long list splits by item. Each page carries the
document name and the product name in its header and «صفحة س من ص» in its
footer. The page on screen is the page that prints (`@page A4` with a break
after each page) and the page that exports: PNG one file per page, and a PDF
with one PDF page per page instead of one image sliced at fixed heights.

## Load

`load.mjs` measures what the page costs on the machine that runs it: wall time,
JavaScript heap, DOM nodes and the longest main-thread freeze for one document
at 10, 100, 500, 1000 and 2000 pages plus a heavy 500-page and 2000-page file,
then five conversions in a row and five at once in five tabs. It also counts
network calls during a local conversion, to show that nothing leaves the page.

```bash
node tools/tests/load.mjs            # the normal set, about 45s on one core
LOAD_BIG=1 node tools/tests/load.mjs # 5000 and 10000 pages, about 60s
```

The numbers are printed as a table and written to `tools/out/tests/load.json`.
They describe the machine you run them on: the tool is client-side, so the
ceiling is the reader's own browser, not a server. Process RSS is not reported
because a browser's processes share memory and summing their RSS double counts
it; the heap and DOM numbers are what belong to one document.
