# PDF to Visuals

**Turn a PDF, a Word document or a PowerPoint deck into fourteen outputs, entirely inside the browser: visuals, sourced reports, study aids, a slide deck, an audio script and a data table.**

No server, no upload, no build step, no account. One HTML file. Built Arabic-first: right-to-left layout, Arabic-Indic numerals and proper Arabic typography by default, with English documents handled too.

![The four outputs, rendered from a fictional demo document with no key (local mode)](preview.jpg)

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
| Briefing report | Overview, key points, figures, rules, and what the document ends with — every line cited | PNG, PDF, Markdown |
| Study guide | Objectives, concepts, per-section points, figures to memorise, practice questions | PNG, PDF, Markdown |
| FAQ | Question/answer pairs built from the sections, figures and dates, answers cited | PNG, PDF, Markdown |
| Post | A short readable article: intro, one section per part of the document, figures, close | PNG, PDF, Markdown |
| Flashcards | An interactive deck: flip, "got it"/"missed it", shuffle, missed-only practice, progress | CSV |
| Quiz | Multiple choice with a hint, the answer explained and its source, score, retake | CSV |
| Slide deck | 16:9 slides from the sections, pick which slides to include, present mode | PDF |
| Audio script | Four formats (deep dive, brief, critique, debate) as a two-host script, with a source per line | Markdown, browser speech |
| Data table | Every figure, date, definition and rule as rows with type, context and source | CSV |
| Citations | Every quote used, grouped by page/slide, plus the share of claims that are cited | PNG, PDF |
| Ask the document | A question box: the answer is the document's own sentences with their page, or an explicit "not in this document" | none (in page) |

## Citations you can check

Every line in the reports, cards, quiz and table is either a verbatim span of a named unit or it is marked **بدون توثيق** (unsupported). Matching normalises whitespace, diacritics and Arabic letter forms, then requires a contiguous substring — a paraphrase or reordered fragment is never attributed to a page. Each citation is a clickable `[n]` that shows the quote, and the Citations sheet reports how many claims are cited.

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

1. Drop a PDF, `.docx` or `.pptx`. The text is extracted in the page and all fourteen outputs are rendered immediately, with no key and nothing sent off the page.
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
- **Model output needs a human read.** Numbers, dates, quotes and the outline are taken from the document text itself, but the section structure and rules come from the model and should be checked. Model lines that cannot be found verbatim in the document are shown as unsupported instead of being given a page.
- **The audio is a script, not studio audio.** Playback uses the browser's speech synthesis; there are no generated studio voices.
- **Not covered:** video overviews, chat over the document, and web/YouTube sources. Mind maps are printable, not pan-and-zoom canvases.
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
node tools/e2e.mjs                      # 92 checks, screenshots in tools/out/
```

## How good is it? (measured, not promised)

`tools/check_reference.py` scores the outputs against a reference answer key written by hand from the fixture, and checks that every row is a verbatim span of the source:

```bash
node tools/measure.mjs fixtures/workshop.docx /tmp/workshop.json
python3 tools/check_reference.py /tmp/workshop.json fixtures/workshop.docx
```

On `fixtures/workshop.docx` (12 Dec 2026): 23/23 hand-written key points present, 10/10 reference figures, 3/3 dates, 17/17 rules, 39/39 rows backed by a verbatim span, 48/48 claims cited. A hand audit of 12 sampled output lines (`tools/reference/workshop-audit.md`) scored 12/12 correct with the right page. These are our own numbers against our own fixtures; NotebookLM was not run on them, so there is no head-to-head.

## Licence

MIT. See [LICENSE](LICENSE).
