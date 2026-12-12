# PDF to Visuals

**Turn a PDF into four publish-ready visuals: a structured summary, a mind map, an infographic and a printable one-pager, entirely inside the browser.**

No server, no upload, no build step, no account. One HTML file. Built Arabic-first: right-to-left layout, Arabic-Indic numerals and proper Arabic typography are the default, not an afterthought.

[اقرأ بالعربي](README.ar.md)

![The four outputs generated from a real 9-page production guide](preview.jpg)

## What you get

| Output | What it holds | Download |
| --- | --- | --- |
| Structured summary | Sections, binding rules, key numbers | PNG, PDF |
| Mind map | The document's sections grouped into colour-coded axes | PNG, PDF |
| Infographic | Headline numbers, the working steps, the hard rules, warnings | PNG, PDF |
| One-pager | A printable sheet: title, one quote, four blocks, numbers strip | PNG, PDF, print |

Every output renders live on the page at full resolution and downloads as a file. Nothing is rendered on a server.

## Try it

Hosted, no install: **https://latarq527-gif.github.io/pdf-to-visuals/**

Or run it yourself: download `index.html` and open it in any modern browser. That is the whole install.

### Steps

1. Get a free Gemini API key from [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Paste it into the first field and press save. It is stored in your browser's `localStorage` and sent to Google only.
3. Drop a PDF in. The text is extracted in the page with pdf.js.
4. Press generate. Four outputs appear, each with its own download buttons.

## Providers

| Provider | Model | Notes |
| --- | --- | --- |
| Google Gemini (default) | `gemini-3.8-flash`, then `gemini-4-hydrogen`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-2.0-flash` | Free tier. Accepts browser-origin requests. Best structure quality. The page tries this list in order, skips any model the API says is retired, and remembers the one that worked. |
| Groq | `llama-3.3-70b-versatile` | Free tier. Some browsers may block the call; the app says so and falls back. |
| No key | none | Local shape-based extraction. Offline, rough, useful for a quick look. |

## Privacy

- The PDF never leaves the browser. Extraction happens in the page.
- The API key lives in `localStorage` and goes to the chosen provider and nowhere else.
- Document text reaches a provider only in Gemini or Groq mode. No-key mode makes no network call with your document.
- No analytics, no tracking, no backend, no cookies of its own.

## Limitations

- **Text PDFs only.** Scanned pages need OCR first. The app tells you when it extracts almost nothing.
- **About 26,000 characters reach the model.** Longer documents are truncated, so later sections can be missed.
- **The no-key mode is a rough fallback.** It guesses structure from line shape, so it misreads some numbers and rules. Use it to preview, not to publish.
- **AI output needs a human read.** Numbers, rules and warnings should be checked before anything goes out.
- **First run needs internet.** Fonts and the three libraries (pdf.js, html2canvas, jsPDF) load from a CDN.

## How it works

1. **Extract.** pdf.js pulls text per page, grouping items into lines by position, so RTL order survives.
2. **Structure.** The text goes to Gemini or Groq with a strict JSON schema, or to the local heuristic in no-key mode.
3. **Render.** The JSON fills four HTML templates with Arabic fonts and RTL layout.
4. **Export.** html2canvas captures each sheet at 2x, and jsPDF packs the capture into a paginated PDF.

## Licence

MIT. See [LICENSE](LICENSE).
