# Tests

Eleven tests over the real page, in a real headless Chrome. No npm packages, no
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

Test 11 records a real bug rather than a promise that holds today: a PDF page
with no extractable text (a scanned cover, a full-page figure, a blank page)
renumbers the pages after it, so every citation chip after it names the wrong
page. It fails until that is fixed in `index.html` (`buildDoc` renumbers units
that `extractPdf` already numbered by physical page).

The helpers are plain modules: `pdf.mjs` writes a PDF by hand, `zip.mjs` writes
a stored ZIP, `docx.mjs` builds a `.docx` on top of it, and `cdp.mjs` is the
Chrome DevTools session `tools/e2e.mjs` also uses.
