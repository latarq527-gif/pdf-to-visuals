/**
 * Ten tests over the real page, in a real headless Chrome. No npm packages.
 *
 *   node --test tools/tests/pdf-to-visuals.test.mjs
 *
 * The documents are built by the test itself (tools/tests), so there is no
 * fixtures step and nothing to download: a text PDF, a 25-page PDF, a 200-page
 * PDF, an image-only "scan", a zero-page PDF, a corrupt PDF, a .txt, a legacy
 * .doc and an Arabic right-to-left .docx. Each test opens index.html, feeds it
 * one file and asserts what the app reports about itself.
 *
 * These tests describe what the tool promises, not what it happens to do: when
 * one fails, the tool has a real problem, and the test is meant to keep failing
 * until the tool is fixed.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { makePdf, textPdf } from "./pdf.mjs";
import { makeDocx } from "./docx.mjs";
import { launch, loadFile, OUT, STATE } from "./cdp.mjs";

const FIXTURES = join(OUT, "fixtures");
const files = {};

/** The Arabic document used by the RTL and citation tests. */
const ARABIC_BLOCKS = [
  { h1: "دليل الورشة الزراعية" },
  { p: "المسافة بين الشتلات تكون ٤٠ سم في كل صف." },
  { p: "الري بالتنقيط يوفر الماء ويقلل الحشائش في الحقل." },
  { h2: "المواعيد" },
  { p: "موعد التسليم النهائي ٢٠ مارس ٢٠٢٦ لكل المشاركين." },
  { p: "موعد الحرث ١٢ مارس ٢٠٢٦ قبل بداية الزراعة." },
  { li: ["اسقِ الشتلات كل أسبوع في الصباح الباكر", "لا تزرع قبل ١٢ مارس حتى ينتهي الحرث"] },
  { table: [["البند", "القيمة"], ["المسافة", "٤٠ سم"], ["عدد الصفوف", "٦ صفوف"]] },
];

async function buildFixtures() {
  await mkdir(FIXTURES, { recursive: true });

  files.onePage = join(FIXTURES, "one-page.pdf");
  await writeFile(
    files.onePage,
    textPdf([
      [
        "Workshop guide",
        "Water the seedlings 40 cm apart.",
        "Deliver the final report by 20 March 2026.",
      ],
    ]),
  );

  const many = [];
  for (let i = 1; i <= 25; i++) {
    many.push([`Section ${i}: field notes`, `The crew recorded ${i} rows in plot ${i}.`, `Water every ${i} days.`]);
  }
  files.manyPages = join(FIXTURES, "many-pages.pdf");
  await writeFile(files.manyPages, textPdf(many));

  const large = [];
  for (let i = 1; i <= 200; i++) {
    large.push([
      `Section ${i}: field notes for the northern plots`,
      `The crew recorded ${i * 3} rows in plot ${i} and marked each seedling with a numbered tag.`,
      `Keep the rows ${i} cm apart and water twice a week until the harvest.`,
    ]);
  }
  files.large = join(FIXTURES, "large.pdf");
  await writeFile(files.large, textPdf(large));

  // a scan: an image XObject and nothing but a page number, so no text layer
  files.scan = join(FIXTURES, "scan.pdf");
  await writeFile(files.scan, makePdf([{ lines: ["1"], image: { width: 64, height: 64 } }]));

  files.zeroPages = join(FIXTURES, "zero-pages.pdf");
  await writeFile(files.zeroPages, makePdf([]));

  // a common real-world shape: an image-only cover, then pages that do carry text
  files.mixedPages = join(FIXTURES, "mixed-pages.pdf");
  await writeFile(
    files.mixedPages,
    makePdf([
      { image: { width: 32, height: 32 } },
      { lines: ["Introduction", "The workshop covers pruning and irrigation basics."] },
      { lines: ["Conclusion", "Deliver the final report by 20 March 2026 to the committee."] },
    ]),
  );

  // a file that opens with two text-less pages and ends with two more: the
  // numbering has to survive both ends, not just one blank page in the middle
  files.blankEnds = join(FIXTURES, "blank-ends.pdf");
  await writeFile(
    files.blankEnds,
    makePdf([
      { image: { width: 32, height: 32 } },
      { image: { width: 32, height: 32 } },
      { lines: ["Overview", "The crew prepared the nursery beds before the season."] },
      { lines: ["Results", "Every plot yielded more than the previous year's average."] },
      { image: { width: 32, height: 32 } },
      { image: { width: 32, height: 32 } },
    ]),
  );

  files.corrupt = join(FIXTURES, "corrupt.pdf");
  await writeFile(
    files.corrupt,
    Buffer.concat([
      Buffer.from("%PDF-1.7\n"),
      Buffer.from(Array.from({ length: 400 }, (_, i) => (i * 37) % 251)),
    ]),
  );

  files.text = join(FIXTURES, "notes.txt");
  await writeFile(files.text, "just some text, not a document this tool can read");

  files.legacyDoc = join(FIXTURES, "old.doc");
  await writeFile(files.legacyDoc, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]));

  // thirty sections: long enough that every product needs more than one page
  const longDoc = [{ h1: "دليل المزرعة التجريبية" }];
  for (let i = 1; i <= 30; i++) {
    longDoc.push({ h2: `القسم ${i}: العمل الميداني` });
    longDoc.push({ p: `في القسم ${i} نقيس المسافة ${i} سم بين الصفوف قبل الزراعة.` });
    longDoc.push({ p: `يجب تسجيل عدد ${i} نبات في السجل قبل نهاية اليوم.` });
    longDoc.push({ li: [`راجع الأدوات ${i} قبل الخروج`, `لا تترك الصف ${i} بدون ري`] });
  }
  files.manySections = join(FIXTURES, "many-sections.docx");
  await writeFile(files.manySections, makeDocx(longDoc, { rtl: true }));

  files.arabic = join(FIXTURES, "arabic.docx");
  await writeFile(files.arabic, makeDocx(ARABIC_BLOCKS, { rtl: true }));
}

let browser;
let session;

before(async () => {
  await buildFixtures();
  browser = await launch();
  session = browser.session;
});

after(async () => {
  await browser?.close();
});

/* ------------------------------------------------------------------ */

test("1. a one-page PDF becomes one unit and renders all fourteen outputs", async () => {
  const st = await loadFile(session, files.onePage);
  assert.equal(st.err, "", "no error for a valid text PDF");
  assert.equal(st.kind, "pdf", "the PDF reader was picked");
  assert.equal(st.units, 1, "one page, one unit");
  assert.equal(st.sheets, 14, "all fourteen outputs rendered");
  assert.match(st.text, /Water the seedlings 40 cm apart\./, "the page text is extracted verbatim");
  assert.ok(st.data && st.data.sections > 0, "at least one section came out of it");
  assert.ok(st.data.sectionsWithSrc > 0, "the section carries a page number");
  assert.equal(st.cov.canary, true, "the coverage canary reached the last page");
  assert.equal(st.cov.lastLabel, "صفحة ١", "the page is labelled in Arabic-Indic digits");
});

test("2. a 25-page PDF keeps every page, in order, each with its own label", async () => {
  const st = await loadFile(session, files.manyPages);
  assert.equal(st.err, "", "no error");
  assert.equal(st.kind, "pdf");
  assert.equal(st.units, 25, "all 25 pages are units");
  assert.ok(st.text.indexOf("Section 1:") < st.text.indexOf("Section 25:"), "pages stay in reading order");
  assert.match(st.text, /The crew recorded 25 rows in plot 25\./, "the last page's text is present");
  assert.equal(st.cov.lastLabel, "صفحة ٢٥", "the last unit is page 25");
  assert.equal(st.cov.canary, true, "the last page reached the outputs");
  assert.ok(st.data.numbers >= 10, "figures were found across the pages");
});

test("3. a 200-page PDF is read whole, past the old 26,000-character cut", async () => {
  const started = Date.now();
  const st = await loadFile(session, files.large, { wait: 180000 });
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  assert.equal(st.err, "", "no error on a long document");
  assert.equal(st.units, 200, "every page is a unit");
  assert.ok(st.chars > 26000, `the extracted text is ${st.chars} characters, above the old cut`);
  assert.equal(st.sheets, 14, "all fourteen outputs rendered");
  assert.equal(st.cov.canary, true, "the canary reached page 200, so the tail was not dropped");
  assert.equal(st.cov.lastLabel, "صفحة ٢٠٠", "the last unit is page 200");
  console.log(`      (200 pages read and rendered in ${seconds}s)`);
});

test("4. an image-only PDF is reported as a scan, never summarised as if it had text", async () => {
  const st = await loadFile(session, files.scan);
  assert.equal(st.sheets, 0, "no outputs are rendered from a file with no text layer");
  assert.equal(st.errVisible, true, "the page says what is wrong");
  assert.match(st.err, /سكانر|ممسوحة/, "it names the scanned-file cause");
  assert.match(st.err, /OCR/, "it tells the user what would fix it");
  assert.match(st.placeholder, /OCR/, "the placeholder repeats the next step");
});

test("5. a zero-page PDF is an honest error, not a crash or an empty summary", async () => {
  const st = await loadFile(session, files.zeroPages);
  assert.equal(st.sheets, 0, "nothing is rendered");
  assert.equal(st.errVisible, true, "the error is shown");
  assert.match(st.err, /صفر/, "the message names the real problem: zero pages");
  assert.ok(st.units === 0 && st.kind === "", "no half-built document is left behind");
  const alive = await session.ev("typeof loadFile === 'function' && document.querySelectorAll('.sheet').length");
  assert.equal(alive, 0, "the page is still alive and holds no stale sheets");
});

test("6. a corrupt PDF is refused clearly, and the page recovers for the next file", async () => {
  const bad = await loadFile(session, files.corrupt);
  assert.equal(bad.sheets, 0, "nothing is rendered from a broken file");
  assert.match(bad.err, /مش PDF سليم/, "the message says the file is not a valid PDF");
  const good = await loadFile(session, files.onePage);
  assert.equal(good.err, "", "the next good file loads without the old error");
  assert.equal(good.sheets, 14, "the page fully recovered");
  assert.equal(good.units, 1, "and read the new file, not the old one");
});

test("7. an unsupported format is refused with the list of what is supported", async () => {
  const txt = await loadFile(session, files.text);
  assert.equal(txt.sheets, 0, "a .txt renders nothing");
  assert.match(txt.err, /مش مدعومة/, "the format is refused in plain words");
  assert.match(txt.err, /PDF/, "the message lists PDF");
  assert.match(txt.err, /docx/, "the message lists .docx");
  assert.match(txt.err, /pptx/, "the message lists .pptx");

  const legacy = await loadFile(session, files.legacyDoc);
  assert.equal(legacy.sheets, 0, "a legacy .doc renders nothing");
  assert.match(legacy.err, /DOC/, "the message names the old format");
  assert.match(legacy.err, /\.docx/, "and says what to save it as");
});

test("8. an Arabic right-to-left DOCX keeps its text, headings and Arabic-Indic figures", async () => {
  const st = await loadFile(session, files.arabic);
  assert.equal(st.err, "", "no error");
  assert.equal(st.kind, "docx", "the Word reader was picked");
  assert.ok(st.units >= 2, `the document split into units (got ${st.units})`);
  assert.ok(st.outline >= 2, "both headings are in the outline");
  assert.match(st.text, /المسافة بين الشتلات تكون ٤٠ سم في كل صف\./, "the Arabic sentence survives verbatim");
  assert.match(st.text, /موعد التسليم النهائي ٢٠ مارس ٢٠٢٦/, "the date line survives");
  assert.equal(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(st.text), false, "no bidi control characters leak into the text");
  assert.equal(st.sheets, 14, "all fourteen outputs rendered");

  const facts = await session.ev(`(() => ({
    values: state.data.numbers.map(n => n.value),
    units: state.data.numbers.map(n => n.unit),
    dates: state.data.dates.map(d => d.when),
    sectionSrcs: state.data.sections.map(s => s.src)
  }))()`);
  assert.ok(facts.values.includes("٤٠"), `the Arabic-Indic figure is read as a number (got ${facts.values.join(", ")})`);
  assert.ok(facts.units.includes("سم"), "its unit is kept");
  assert.ok(facts.dates.some((d) => /٢٠ مارس/.test(d)), `the named Arabic date is found (got ${facts.dates.join(" | ")})`);
  assert.ok(facts.sectionSrcs.every((s) => s), "every section is tied to a unit");
});

test("9. the text helpers and scanners behave on their own inputs", async () => {
  const r = await session.ev(`(() => {
    const doc = buildDoc({ kind: 'docx', units: [
      { n: 1, label: 'قسم ١', title: 'القسم الأول: المقدمة',
        text: 'القسم الأول: المقدمة\\nالمسافة بين الشتلات تكون ٤٠ سم.\\nموعد التسليم ٢٠ مارس ٢٠٢٦.' },
      { n: 2, label: 'قسم ٢', title: 'الخطوة الثانية',
        text: 'الخطوة الثانية\\n1. ارسم المخطط على ورقة.\\nThe batch ran 2026-03-12 with 26,000 words.' }
    ], outline: [], tables: [] });
    const index = buildUnitIndex(doc);
    return {
      kinds: ['a.PDF', 'b.docx', 'c.pptx', 'd.doc', 'e.rtf', 'f.txt', 'g']
        .map(n => detectKind({ name: n, type: n === 'g' ? 'application/pdf' : '' })),
      repaired: cleanText('األول'),
      bidi: cleanText('نص\\u200f فيه\\u200e علامات'),
      key: normKey('القسم  الأول: المقدمة!'),
      heads: ['القسم الأول: المقدمة', '2. مراجعة الشتلات', 'جملة عادية تنتهي بنقطة.', 'الخطوة الثانية']
        .map(l => looksLikeHeading(l)),
      outline: inferOutline(doc.units, 'docx').map(o => o.title),
      numbers: scanNumbers(doc).map(n => n.value + '|' + n.unit),
      dates: scanDates(doc).map(d => d.when),
      citeVerbatim: locateCitation(index, 'المسافة بين الشتلات تكون ٤٠ سم'),
      citeParaphrase: locateCitation(index, 'المسافة اللي بين الشتلات حوالي ٤٠ سم'),
      citeShort: locateCitation(index, '٤٠ سم')
    };
  })()`);

  assert.deepEqual(
    r.kinds,
    ["pdf", "docx", "pptx", "legacy-doc", "legacy-rtf", "unknown", "pdf"],
    "detectKind maps names and MIME types to the right reader",
  );
  assert.equal(r.repaired, "الأول", "a decomposed lam-alef is repaired");
  assert.equal(r.bidi, "نص فيه علامات", "bidi control characters are stripped");
  assert.equal(r.key, "القسم الأول المقدمة", "normKey folds case and punctuation for matching");
  assert.deepEqual(
    r.heads,
    [1, 2, 0, 1],
    "a keyword heading and a numbered heading are recognised, a plain sentence is not",
  );
  assert.deepEqual(r.outline, ["القسم الأول: المقدمة", "الخطوة الثانية"], "the outline comes from the headings");
  assert.ok(r.numbers.includes("٤٠|سم"), `the Arabic-Indic figure keeps its unit (got ${r.numbers.join(", ")})`);
  assert.ok(r.numbers.some((n) => n.startsWith("26,000")), "a thousands-separated figure is kept");
  assert.ok(r.dates.includes("٢٠ مارس ٢٠٢٦"), "an Arabic named date is parsed");
  assert.ok(r.dates.includes("2026-03-12"), "an ISO date is parsed");
  assert.equal(r.citeVerbatim, 1, "a verbatim sentence is cited to its unit");
  assert.equal(r.citeParaphrase, null, "a paraphrase is not given a page");
  assert.equal(r.citeShort, null, "a fragment too short to check is not given a page");
});

test("10. citations: only verbatim spans get a page, and nothing is passed off as sourced", async () => {
  const st = await loadFile(session, files.arabic);
  assert.equal(st.err, "", "no error");

  const r = await session.ev(`(() => {
    const d = state.nb.doc, n = state.nb, corpus = n.corpus;
    const verbatim = nbClaim(d, corpus, 'المسافة بين الشتلات تكون ٤٠ سم في كل صف');
    const paraphrase = nbClaim(d, corpus, 'المسافة اللي بين الشتلات حوالي ٤٠ سم');
    const reordered = nbClaim(d, corpus, 'في كل صف تكون الشتلات ٤٠ سم');
    const stats = nbStats(n.claims);
    return {
      verbatim: verbatim && verbatim.ok,
      paraphrase: paraphrase && paraphrase.ok,
      reordered: reordered && reordered.ok,
      stats: stats,
      unsupportedMarks: document.querySelectorAll('.nb-unsup').length,
      citeMarks: document.querySelectorAll('.nb-cite').length,
      csvHead: nbCsv([['a', 'b'], ['1', '2']]).charCodeAt(0),
      reports: n.reports.map(r => ({ id: r.id, items: r.blocks.reduce((a, b) => a + b.items.length, 0), sources: r.sources.length }))
    };
  })()`);

  assert.equal(r.verbatim, true, "a sentence copied from the document is cited");
  assert.equal(r.paraphrase, false, "a paraphrase is not cited");
  assert.equal(r.reordered, false, "a reordered fragment is not cited");
  assert.equal(r.stats.pct, 100, `every rendered claim is a verbatim span (${r.stats.ok}/${r.stats.total})`);
  assert.equal(r.unsupportedMarks, 0, "no claim is shown as sourced when it is not");
  assert.ok(r.citeMarks > 10, `citation markers are rendered (got ${r.citeMarks})`);
  assert.ok(r.reports.length === 4 && r.reports.every((x) => x.items > 0 && x.sources > 0), "all four reports carry their sources");
  assert.equal(r.csvHead, 65279, "CSV exports start with a BOM so Excel reads Arabic correctly");
});

/* A page with no extractable text (a scanned cover, a full-page figure, a blank
   page) must not renumber the pages after it: every citation chip in every
   output is the page the claim came from, so a shifted label is a wrong page. */
test("11. a PDF page with no text must not renumber the pages after it", async () => {
  const st = await loadFile(session, files.mixedPages);
  assert.equal(st.err, "", "no error");
  const labels = await session.ev("state.units.map(u => ({ label: u.label, title: u.title }))");
  const intro = labels.find((u) => /Introduction/.test(u.title));
  const conclusion = labels.find((u) => /Conclusion/.test(u.title));
  assert.ok(intro, "the page that carries text was read");
  assert.equal(intro.label, "صفحة ٢", "it is page 2 of the file, so it must be labelled page 2");
  assert.equal(conclusion.label, "صفحة ٣", "and the last page is page 3");
});

test("12. text-less pages at both ends keep the numbering and the canary honest", async () => {
  const st = await loadFile(session, files.blankEnds);
  assert.equal(st.err, "", "no error");
  assert.equal(st.units, 6, "all six pages are units, blank ones included");
  assert.equal(st.sheets, 14, "all fourteen outputs still render");

  const units = await session.ev("state.units.map(u => ({ n: u.n, label: u.label, title: u.title }))");
  const overview = units.find((u) => /Overview/.test(u.title));
  const results = units.find((u) => /Results/.test(u.title));
  assert.equal(overview.label, "صفحة ٣", "two blank pages before it, so the text page is page 3");
  assert.equal(results.label, "صفحة ٤", "and the next one is page 4");

  const srcs = await session.ev("state.data.sections.map(s => s.src)");
  assert.ok(srcs.every((n) => n >= 3), `no section is attributed to a blank page (got ${srcs.join(", ")})`);
  assert.ok(srcs.includes(3), "the overview section is cited to page 3");

  assert.equal(st.cov.canary, true, "the canary reads the last page that has text");
  assert.equal(st.cov.lastLabel, "صفحة ٤", "which is page 4, not the two blank pages after it");
});

test("13. every product is laid out as A4 pages that fit, are numbered, and export page by page", async () => {
  const st = await loadFile(session, files.manySections);
  assert.equal(st.err, "", "no error on a 30-section document");
  assert.equal(st.sheets, 14, "all fourteen outputs still render");

  const info = await session.ev(`(() => {
    const ids = Object.keys(PAGE_PRODUCTS);
    const pages = Array.from(document.querySelectorAll('.page'));
    const bad = [];
    for (const p of pages) {
      const b = p.querySelector('.pg-body');
      // the visible height of each block; margins between blocks are not content
      let h = 0;
      for (const k of b.children) h += k.offsetHeight;
      if (h > b.clientHeight + 2) bad.push(p.querySelector('.pg-prod').textContent + ' ' + h + '>' + b.clientHeight);
    }
    const per = ids.map(id => ({ id, pages: document.getElementById(id).querySelectorAll('.page').length }));
    const heights = Array.from(new Set(pages.map(p => p.offsetHeight)));
    const shorts = pages.filter(p => p.classList.contains('short')).length;
    const feet = pages.map(p => p.querySelector('.pg-foot').innerText.replace(/\s+/g, ' ').trim());
    const headOk = pages.every(p => p.querySelector('.pg-head').innerText.replace(/\s+/g, ' ').trim().length > 5);
    return { total: pages.length, per, bad, heights, feet, headOk, shorts };
  })()`);

  assert.ok(info.total >= 14, `every product has at least one page (got ${info.total} pages)`);
  assert.equal(info.per.every((p) => p.pages >= 1), true, "no product is left without a page");
  assert.ok(info.per.some((p) => p.pages > 1), "the long products really do spread over several pages");
  assert.deepEqual(info.bad, [], "no page holds content taller than its body, so nothing is cut");
  assert.equal(info.heights.every((h) => h <= 1123), true, "no page is taller than an A4 sheet");
  assert.equal(info.heights.includes(1123), true, "a full page is exactly one A4 sheet");
  assert.ok(info.shorts > 0, "a page with little on it takes its content height instead of a blank sheet");
  assert.equal(info.headOk, true, "every page carries its document name and product name");

  // page numbers run 1..N inside each product, in order
  const numbering = await session.ev(`(() => {
    const ids = Object.keys(PAGE_PRODUCTS);
    const bad = [];
    for (const id of ids) {
      const pages = Array.from(document.getElementById(id).querySelectorAll('.page'));
      pages.forEach((p, i) => {
        const t = p.querySelector('.pg-foot').innerText;
        if (!new RegExp('صفحة ' + ar(i + 1) + ' من ' + ar(pages.length)).test(t)) bad.push(id + ' p' + (i + 1) + ': ' + t);
      });
    }
    return bad;
  })()`);
  assert.deepEqual(numbering, [], "page numbers read «صفحة س من ص» and are correct on every page");

  // the export is one PDF page per page, not one sliced image
  const exported = await session.ev(`(async () => {
    const el = document.getElementById('sheet-rep-study');
    const pages = el.querySelectorAll('.page').length;
    await ensureLib('html2canvas');
    const canvases = await capturePages(el);
    const jsPDF = window.jspdf.jsPDF;
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
    canvases.forEach((c, i) => { if (i) pdf.addPage(); pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, pw, ph); });
    return { pages, canvases: canvases.length, pdfPages: pdf.getNumberOfPages(), size: pdf.output('blob').size,
             a4: [Math.round(pw), Math.round(ph)] };
  })()`);
  assert.ok(exported.pages > 1, "the study guide needs more than one page here");
  assert.equal(exported.canvases, exported.pages, "one canvas per page");
  assert.equal(exported.pdfPages, exported.pages, "one PDF page per page, no slicing");
  assert.ok(exported.size > 1000, "the PDF has content");
});
