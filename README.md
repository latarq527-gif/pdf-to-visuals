# PDF to Visuals

**Turn a PDF, a Word document or a PowerPoint deck into eight publish-ready visuals, entirely inside the browser.**

No server, no upload, no build step, no account. One HTML file. Built Arabic-first: right-to-left layout, Arabic-Indic numerals and proper Arabic typography by default, with English documents handled too.

![The outputs generated from a real production guide](preview.jpg)

## What you get

| Output | What it holds | Download |
| --- | --- | --- |
| Structured summary | Sections with their page/slide, binding rules, key numbers, coverage line | PNG, PDF |
| Mind map | The document's sections grouped into colour-coded axes | PNG, PDF |
| Infographic | Headline numbers, comparison bars, the working steps, the hard rules, warnings | PNG, PDF |
| One-pager | A printable sheet: title, one quote, four blocks, numbers strip | PNG, PDF, print |
| Numbers & comparisons | Every number found in the document, with its context and where it came from | PNG, PDF |
| Full outline | Every heading in the document with its page/slide | PNG, PDF |
| Timeline | Dates found in the document, in order | PNG, PDF |
| Quotes | Verbatim sentences from the document, each with its page/slide | PNG, PDF |

## Input formats

| Format | Reader | Notes |
| --- | --- | --- |
| PDF | pdf.js | Text PDFs only. A scanned PDF has no text layer and is reported as such instead of being summarised. |
| Word `.docx` | mammoth | Headings, paragraphs, lists and tables. |
| PowerPoint `.pptx` | JSZip + OOXML | Slide order from the presentation, titles, body text and tables. |
| `.doc`, `.ppt`, `.rtf`, `.odt`, `.odp` | none | The page says the format is not supported and asks for `.docx`/`.pptx` or a PDF. |

## Try it

Hosted, no install: **https://latarq527-gif.github.io/pdf-to-visuals/**

Or run it yourself: download `index.html` and open it in any modern browser. That is the whole install.

### Steps

1. Drop a PDF, `.docx` or `.pptx`. The text is extracted in the page and the eight outputs are rendered immediately, with no key and no network.
2. Optional: paste a Gemini API key (free tier) and press generate for a model-written structure. The key is stored in your browser's `localStorage` and goes only to the provider you picked.
3. Every sheet downloads as PNG or PDF.

## Coverage, not just a summary

Long documents used to be cut at the first 26,000 characters. Now:

- the whole extracted text is used: the model path splits it into chunks on document boundaries, analyses each chunk and merges the results;
- the page prints what it read (units, characters) next to what the summary actually cites, and whether the **last unit** of the document appears in the output (a canary);
- every section, rule and number carries a page/slide/section chip, and a chip is only shown when the text could be found in that unit — never guessed.

## Providers

| Provider | Model | Notes |
| --- | --- | --- |
| Google Gemini (default) | `gemini-3.8-flash`, then `gemini-4-hydrogen`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-2.0-flash` | Free tier. Accepts browser-origin requests. The page tries the list in order, skips a model the API says is retired, remembers the one that worked, and asks the API for the list of models the key can use when every name fails. |
| Groq | `llama-3.3-70b-versatile` | Free tier. Some browsers may block the call; the app says so and falls back. |
| No key | none | Local extraction. No network call at all. |

## Privacy

- The document never leaves the browser. Extraction happens in the page.
- **Local mode sends nothing.** With a key, the extracted text (not the file) is sent to the provider you chose, in chunks, and the page says so under the provider selector.
- The API key lives in `localStorage` and goes to that provider only.
- No analytics, no tracking, no backend, no cookies of its own.
- Document text is always rendered as text, never as HTML: a document cannot inject markup or script into the page.

## Limitations

- **Text documents only.** Scanned pages need OCR first; the page says so instead of pretending to summarise.
- **Model output needs a human read.** Numbers, dates, quotes and the outline are taken from the document text itself, but the section structure and rules come from the model and should be checked.
- **First run needs internet.** Fonts and the libraries (pdf.js, mammoth, JSZip, html2canvas, jsPDF) load from a CDN, with a fallback CDN per library.

## Repository layout

```
index.html                 the whole tool (single file, no build step)
fixtures/                  generated test documents (not in git): Arabic PDF/DOCX/PPTX, a long
                           40-section guide, an English DOCX, an untrusted-content DOCX, a .doc
tools/check_fixtures.py    builds the fixtures and measures them independently (Python)
tools/e2e.mjs              headless-Chrome end-to-end checks + screenshots (Node, no npm deps)
```

The page itself is JavaScript. The repository adds Python for the fixtures and the independent
coverage measurement, and Node (also JavaScript) for the browser test runner.

```bash
python3 tools/check_fixtures.py build   # write fixtures/ (PDFs need LibreOffice)
python3 tools/check_fixtures.py check   # fixtures/expected.json, measured outside the browser
node tools/e2e.mjs                      # 51 checks, screenshots in tools/out/
```

## Licence

MIT. See [LICENSE](LICENSE).
