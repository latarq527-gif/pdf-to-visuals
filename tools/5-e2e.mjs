#!/usr/bin/env node
/**
 * End-to-end check of index.html in a real headless Chrome, no npm packages.
 *
 * It opens the page from disk, feeds it the fixtures, and asserts what the app
 * reports: units extracted, the fourteen outputs, coverage, citations, the model
 * fallback, the legacy-format warning, and that document text can never inject
 * markup or script. Screenshots of the interesting sheets land in tools/out/.
 *
 *   python3 tools/check_fixtures.py build
 *   python3 tools/check_fixtures.py check
 *   node tools/e2e.mjs
 *
 * Needs google-chrome (or CHROME=/path/to/chrome) and node 22+.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const OUT = join(HERE, "out");
const PAGE = "file://" + join(ROOT, "index.html");
const CHROME = process.env.CHROME || "google-chrome";
const PORT = 9500 + Math.floor(Math.random() * 300);

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitForJson() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error("chrome did not expose a page target");
}

class Session {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else res(msg.result || {});
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, reject) => {
      this.pending.set(id, { resolve: res, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async ev(expression) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("page exception: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  async setFile(path) {
    const doc = await this.send("DOM.getDocument", { depth: -1 });
    const node = await this.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#file" });
    await this.send("DOM.setFileInputFiles", { files: [path], nodeId: node.nodeId });
  }
  async shot(name, selector) {
    let clip;
    if (selector) {
      clip = await this.ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null; el.scrollIntoView({block:'center'});
        const b = el.getBoundingClientRect();
        // captureScreenshot clips in page coordinates, so add the scroll offset back
        return { x: Math.max(0, b.x + window.scrollX), y: Math.max(0, b.y + window.scrollY),
                 width: Math.min(1400, b.width), height: Math.min(1400, b.height), scale: 1 }; })()`);
      if (!clip) return;
    }
    const params = { format: "png" };
    if (clip) params.clip = clip;
    params.captureBeyondViewport = true;
    const { data } = await this.send("Page.captureScreenshot", params);
    await writeFile(join(OUT, name), Buffer.from(data, "base64"));
  }
}

const STATE = `(() => ({
  kind: state.kind, units: state.units.length, chars: state.chars,
  charsNoSpace: (state.text || '').replace(/\\s/g, '').length,
  outline: state.outline.length, sheets: document.querySelectorAll('.sheet').length,
  cover: document.getElementById('cover').textContent,
  err: document.getElementById('err').textContent,
  errVisible: !document.getElementById('err').classList.contains('hidden'),
  notice: document.getElementById('notice').textContent,
  data: state.data ? {
    source: state.data.source, sections: state.data.sections.length, rules: state.data.rules.length,
    numbers: state.data.numbers.length, dates: state.data.dates.length,
    quotes: state.data.quotes.length, comparisons: state.data.comparisons.length,
    sectionsWithSrc: state.data.sections.filter(s => s.src).length,
    rulesWithSrc: state.data.rules.filter(r => r.src).length
  } : null,
  cov: state.coverage, xss: window.__xss || 0,
  sumText: (document.getElementById('sheet-sum') || {}).textContent || ''
}))()`;

/* A stand-in for the Gemini endpoint: it answers each chunk with JSON built from
   the prompt it received, so the app's chunking, merging and citations are
   exercised without a real key or a real model. */
const STUB = `(() => {
  window.__calls = [];
  window.fetch = function (url, opts) {
    url = String(url);
    if (url.indexOf('/models?') > -1) {
      return Promise.resolve(new Response(JSON.stringify({ models: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    if (url.indexOf(':generateContent') > -1) {
      window.__calls.push(url);
      let prompt = '';
      try { prompt = JSON.parse(opts.body).contents[0].parts[0].text; } catch (e) {}
      const lines = prompt.split('\\n').map(s => s.trim()).filter(s => s.length > 8 && !/^هذا الجزء|^استخرج|^النص:/.test(s));
      // a real model summarises the whole chunk, so the stub keeps lines from both
      // ends of it; that way the canary check proves the last chunk really arrived
      const picked = lines.slice(0, 3).concat(lines.slice(-3));
      const sections = picked.map(t => ({ title: t.slice(0, 90), points: [] }));
      const payload = {
        title: 'AI title', subtitle: 'stub', lead: 'lead ' + lines.length,
        sections: sections,
        rules: lines.slice(0, 3),
        warnings: [],
        steps: []
      };
      return Promise.resolve(new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] }, finishReason: 'STOP' }]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    return Promise.reject(new Error('unexpected url ' + url));
  };
  return 'stubbed';
})()`;

async function main() {
  await mkdir(OUT, { recursive: true });
  let expected = {};
  try { expected = JSON.parse(await readFile(join(ROOT, "fixtures", "expected.json"), "utf8")); }
  catch { console.log("note: fixtures/expected.json missing, run tools/check_fixtures.py check first"); }
  const required = ["workshop.pdf", "workshop.docx", "workshop.pptx", "long.pdf", "long.docx", "english.docx", "untrusted.docx", "legacy.doc", "series.docx"];
  const missing = [];
  for (const f of required) {
    try { await readFile(join(ROOT, "fixtures", f)); } catch { missing.push(f); }
  }
  if (missing.length) {
    console.error("missing fixtures: " + missing.join(", "));
    console.error("build them first:  python3 tools/check_fixtures.py build");
    process.exit(2);
  }

  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    `--remote-debugging-port=${PORT}`, "--window-size=1400,1000",
    `--user-data-dir=${join(tmpdir(), "doctool-e2e-" + process.pid)}`, PAGE
  ], { stdio: "ignore" });

  try {
    const wsUrl = await waitForJson();
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
    const s = new Session(ws);
    await s.send("Page.enable"); await s.send("Runtime.enable"); await s.send("Log.enable"); await s.send("DOM.enable");
    await sleep(1200);

    async function loadFixture(file, { wait = 90000 } = {}) {
      await s.ev("document.getElementById('reset').click(); 1");
      await sleep(300);
      await s.setFile(join(ROOT, "fixtures", file));
      const t0 = Date.now();
      while (Date.now() - t0 < wait) {
        const st = await s.ev(STATE);
        if (st.sheets === 14 || st.errVisible) return st;
        await sleep(300);
      }
      return await s.ev(STATE);
    }

    // ---- 1..3 the three formats ----
    for (const [file, kind, shotPrefix] of [["workshop.pdf", "pdf", "pdf"], ["workshop.docx", "docx", "docx"], ["workshop.pptx", "pptx", "pptx"]]) {
      const st = await loadFixture(file);
      const exp = expected[file] || {};
      check(`${file}: fourteen outputs`, st.sheets === 14, `sheets=${st.sheets}`);
      check(`${file}: reader picked`, st.kind === kind, `kind=${st.kind}`);
      if (exp.units) check(`${file}: units match the outside count`, Math.abs(st.units - exp.units) <= (kind === "docx" ? 1 : 0), `page=${st.units} python=${exp.units}`);
      if (exp.chars) {
        const ratio = st.charsNoSpace / exp.chars;
        // pdftotext folds Arabic lam-alef ligatures and drops some spacing, so PDF counts
        // are compared with a wider band than Word/PowerPoint.
        const band = kind === "pdf" ? 0.2 : 0.15;
        check(`${file}: text coverage within ${Math.round(band * 100)}%`,
          ratio > 1 - band && ratio < 1 + band,
          `page=${st.charsNoSpace} python=${exp.chars} ratio=${ratio.toFixed(2)}`);
      }
      check(`${file}: last unit reached (canary)`, st.cov && st.cov.canary === true, st.cov ? `probe=${st.cov.canaryProbe}` : "no coverage");
      check(`${file}: numbers found`, st.data && st.data.numbers > 0, `numbers=${st.data && st.data.numbers}`);
      check(`${file}: dates found`, st.data && st.data.dates > 0, `dates=${st.data && st.data.dates}`);
      check(`${file}: sections carry a source`, st.data && st.data.sectionsWithSrc > 0, `withSrc=${st.data && st.data.sectionsWithSrc}`);
      if (file === "workshop.docx") {
        // four different metrics that happen to be numbers: cards, never a chart
        check("workshop.docx: no misleading comparison chart", st.data && st.data.comparisons === 0, `comparisons=${st.data && st.data.comparisons}`);
        const bars = await s.ev("!!document.querySelector('#sheet-info .bars')");
        check("workshop.docx: infographic draws no bars", bars === false, `bars=${bars}`);
      }
      await s.shot(`${shotPrefix}-summary.png`, "#sheet-sum");
      await s.shot(`${shotPrefix}-numbers.png`, "#sheet-nums");
      await s.shot(`${shotPrefix}-outline.png`, "#sheet-outline");
    }

    // ---- 3b the NotebookLM-parity outputs, checked on a real document ----
    {
      const st = await loadFixture("workshop.docx");
      const nb = await s.ev(`(() => { const n = state.nb; const d = n.doc;
        const claim = (t) => nbClaim(d, n.corpus, t, null);
        return {
          reports: n.reports.map(r => ({ id: r.id, items: r.blocks.reduce((a, b) => a + b.items.length, 0), sources: r.sources.length })),
          cards: n.cards.length, quiz: n.quizItems.length, slides: n.slides.length,
          audio: Object.keys(n.audio).map(k => k + ":" + n.audio[k].lines.length),
          table: n.table.length, claims: n.claims.length, stats: nbStats(n.claims),
          citeMarks: document.querySelectorAll(".nb-cite").length,
          unsupMarks: document.querySelectorAll(".nb-unsup").length,
          paraphraseOk: claim("الجملة دي مش موجودة في الملف خالص يا فندم").ok,
          shortFragmentOk: claim("بين الشتلات المسافة تكون أن يجب").ok,
          csvHead: nbCsv([["a", "b"], ["1", "2"]]).charCodeAt(0)
        }; })()`);
      check("new outputs: four reports", nb.reports.length === 4, nb.reports.map(r => r.id).join(","));
      check("new outputs: every report has sourced lines", nb.reports.every(r => r.items > 0 && r.sources > 0),
        nb.reports.map(r => `${r.id}=${r.items}/${r.sources}`).join(" "));
      check("new outputs: flashcards built", nb.cards >= 10, `cards=${nb.cards}`);
      check("new outputs: quiz built", nb.quiz >= 4, `quiz=${nb.quiz}`);
      check("new outputs: slide deck built", nb.slides >= 4, `slides=${nb.slides}`);
      check("new outputs: four audio formats", nb.audio.length === 4 && nb.audio.every(a => +a.split(":")[1] >= 4), nb.audio.join(" "));
      check("new outputs: data table rows", nb.table >= 10, `rows=${nb.table}`);
      check("citations: every claim is a verbatim span", nb.stats.pct === 100, `ok=${nb.stats.ok}/${nb.stats.total}`);
      check("citations: markers rendered in the sheets", nb.citeMarks >= 20, `markers=${nb.citeMarks}`);
      check("citations: no unsupported claim was passed off", nb.unsupMarks === 0, `unsupported=${nb.unsupMarks}`);
      check("citations: a paraphrase is NOT cited", nb.paraphraseOk === false, `ok=${nb.paraphraseOk}`);
      check("citations: a reordered fragment is NOT cited", nb.shortFragmentOk === false, `ok=${nb.shortFragmentOk}`);
      check("exports: CSV starts with a BOM", nb.csvHead === 65279, `code=${nb.csvHead}`);

      await s.ev("document.querySelector('#nb-cards .flash').click(); 1");
      check("flashcards: card flips to the answer", await s.ev("!!document.querySelector('#nb-cards .flash-side.back')"), "");
      await s.ev("document.querySelector('[data-nb=\\'flash-got\\']').click(); 1");
      check("flashcards: progress recorded", (await s.ev("Object.keys(state.nb.got).length")) === 1, "");

      const quizOk = await s.ev(`(() => { const i = state.nb.quiz.items[0].answer;
        document.querySelectorAll("#nb-quiz .quiz-opt")[i].click();
        return (document.querySelector("#nb-quiz .quiz-exp") || {}).textContent || ""; })()`);
      check("quiz: correct answer confirmed with its source", /صح/.test(quizOk) && /«/.test(quizOk), quizOk.slice(0, 40));

      await s.ev("document.querySelector('[data-nb=\\'slide-present\\']').click(); 1");
      check("slides: present mode opens", await s.ev("!!document.getElementById('nb-present')"), "");
      await s.ev("document.querySelector('[data-nb=\\'present-close\\']').click(); 1");
      check("slides: present mode closes", await s.ev("!document.getElementById('nb-present')"), "");

      // the density pass must not come back: no generic goals, no quote-to-section quiz
      const studyText = await s.ev("document.getElementById('sheet-rep-study').textContent");
      check("study guide: no generic learning goals", studyText.indexOf("بعد المراجعة هتقدر") < 0, "");
      check("study guide: no 'which section' questions", studyText.indexOf("من أي قسم") < 0, "");
      const sectionHeads = await s.ev("document.querySelectorAll('#sheet-rep-study .rep-blk h4').length");
      check("study guide: sectioned, not one flat list", sectionHeads >= 3, `blocks=${sectionHeads}`);
      const briefPoints = await s.ev("document.querySelectorAll('#sheet-rep-briefing .rep-blk')[1].querySelectorAll('li').length");
      check("briefing: stays short", briefPoints <= 8, `points=${briefPoints}`);
      const tbl = await s.ev(`(() => { const rows = state.nb.table.filter(r => r.type === "جدول");
        return { rows: rows.length, srcs: Array.from(new Set(rows.map(r => r.src))) }; })()`);
      check("data table: table rows carry their own unit", tbl.rows >= 4 && tbl.srcs.length === 1, `rows=${tbl.rows} units=${tbl.srcs}`);

      // the real export path: capture() must return the whole sheet, not a slice
      const exp = await s.ev(`(async () => { const out = {};
        for (const id of ["sheet-rep-study", "sheet-rep-briefing"]) {
          const el = document.getElementById(id);
          const c = await capture(el);
          out[id] = { h: el.offsetHeight, canvas: c.height, ratio: +(c.height / el.offsetHeight).toFixed(3) };
        }
        out.dataUrl = (await capture(document.getElementById("sheet-rep-study"))).toDataURL("image/png");
        return out; })()`);
      check("export: study sheet captured whole", exp["sheet-rep-study"].ratio === 2, `h=${exp["sheet-rep-study"].h} canvas=${exp["sheet-rep-study"].canvas}`);
      check("export: briefing sheet captured whole", exp["sheet-rep-briefing"].ratio === 2, `h=${exp["sheet-rep-briefing"].h} canvas=${exp["sheet-rep-briefing"].canvas}`);
      await writeFile(join(OUT, "export-study.png"), Buffer.from(exp.dataUrl.split(",")[1], "base64"));

      await s.shot("nb-report.png", "#sheet-rep-briefing");
      await s.shot("nb-study.png", "#sheet-rep-study");
      await s.shot("nb-study.png", "#sheet-rep-study");
      await s.shot("nb-cites.png", "#sheet-cites");
      await s.shot("nb-cards.png", "#nb-cards");
      await s.shot("nb-quiz.png", "#nb-quiz");
      await s.shot("nb-slides.png", "#nb-slides");
      await s.shot("nb-audio.png", "#nb-audio");
    }

    // ---- 3c ask the document: answers with a source, and an honest not-found ----
    {
      await s.ev(`(() => { window.__qaFetch = 0; const real = window.fetch;
        window.fetch = function () { window.__qaFetch++; return real.apply(window, arguments); };
        return 1; })()`);
      const ask = async (q) => {
        await s.ev(`(() => { const i = document.getElementById("nb-qa-input"); i.value = ${JSON.stringify(q)};
          document.querySelector("[data-nb=qa-ask]").click(); return 1; })()`);
        await sleep(200);
        return await s.ev(`(() => { const e = document.querySelectorAll("#nb-qa .qa-entry");
          const last = e[e.length - 1]; return { cls: last.className, text: last.textContent,
            cites: last.querySelectorAll(".nb-cite").length }; })()`);
      };
      const a1 = await ask("كام المسافة بين الشتلات؟");
      check("qa: figure question answered from the document", /٤٠/.test(a1.text) && a1.cls.indexOf("ok") > -1, a1.text.slice(0, 50));
      check("qa: answer carries a citation", a1.cites >= 1, `cites=${a1.cites}`);
      const a2 = await ask("إيه موعد التسليم النهائي؟");
      check("qa: date question answered", /٢٠ مارس/.test(a2.text), a2.text.slice(0, 50));
      check("qa: date answer is the single right date, not every date", !/١٢ مارس/.test(a2.text.split("قريب من السؤال")[0]), a2.text.slice(0, 80));
      const a4 = await ask("إمتى موعد الحرث؟");
      check("qa: the other date question returns its own date", /١٢ مارس/.test(a4.text) && !/٢٠ مارس/.test(a4.text.split("قريب من السؤال")[0]), a4.text.slice(0, 80));
      const a5 = await ask("كام مرة نروي في الشهر؟");
      check("qa: a near-miss question is not answered as if it matched",
        a5.cls.indexOf("none") > -1 || /مش بيستخدم/.test(a5.text), a5.text.slice(0, 70));
      const a6 = await ask("إيه القواعد المهمة في الملف؟");
      check("qa: a rules question returns rules, not the introduction",
        /(لا |ممنوع|تأكد|احرص|راجع)/.test(a6.text) && a6.cites >= 1, a6.text.slice(0, 70));
      const a3 = await ask("كام سعر تذكرة الطيران؟");
      check("qa: missing topic says so instead of inventing", a3.cls.indexOf("none") > -1 && /مش موجود في الملف/.test(a3.text), a3.text.slice(0, 60));
      check("qa: not-found answer carries no citation", a3.cites === 0, `cites=${a3.cites}`);
      const fetches = await s.ev("window.__qaFetch");
      check("qa: answers are local, no network call", fetches === 0, `fetch calls=${fetches}`);
      await s.shot("nb-qa.png", "#nb-qa");
    }

    // ---- 4 long PDF: multi-page, whole document ----
    {
      const st = await loadFixture("long.pdf", { wait: 120000 });
      const exp = expected["long.pdf"] || {};
      check("long.pdf: fourteen outputs", st.sheets === 14, `sheets=${st.sheets}`);
      if (exp.units) check("long.pdf: all pages read", st.units === exp.units, `page=${st.units} python=${exp.units}`);
      check("long.pdf: last page reached (canary)", st.cov && st.cov.canary === true, st.cov ? st.cov.canaryProbe : "");
      check("long.pdf: many sections", st.data && st.data.sections >= 10, `sections=${st.data && st.data.sections}`);
      await s.shot("longpdf-summary.png", "#sheet-sum");
    }

    // ---- 5 English document ----
    {
      const st = await loadFixture("english.docx");
      check("english.docx: fourteen outputs", st.sheets === 14, `sheets=${st.sheets}`);
      check("english.docx: sections found", st.data && st.data.sections >= 4, `sections=${st.data && st.data.sections}`);
      check("english.docx: numbers found", st.data && st.data.numbers > 0, `numbers=${st.data && st.data.numbers}`);
      check("english.docx: dates found", st.data && st.data.dates > 0, `dates=${st.data && st.data.dates}`);
      check("english.docx: title text present", /Preparation/.test(st.sumText), "");
      await s.shot("english-summary.png", "#sheet-sum");
      await s.shot("english-numbers.png", "#sheet-nums");
    }

    // ---- 6 chunked model path, stubbed ----
    {
      await s.ev("document.getElementById('reset').click(); 1");
      await sleep(300);
      await s.ev(STUB);
      await s.ev("document.getElementById('prov').value='gemini'; document.getElementById('prov').dispatchEvent(new Event('change')); document.getElementById('key').value='AIzaSTUBKEY'; 1");
      await s.setFile(join(ROOT, "fixtures", "long.docx"));
      const t0 = Date.now();
      let st;
      while (Date.now() - t0 < 60000) {
        st = await s.ev(STATE);
        if (st.sheets === 14) break;
        await sleep(300);
      }
      await s.ev("document.getElementById('go').click(); 1");
      const t1 = Date.now();
      while (Date.now() - t1 < 60000) {
        st = await s.ev(STATE);
        if (st.data && st.data.source === "ai") break;
        await sleep(400);
      }
      const calls = await s.ev("window.__calls.length");
      check("stub model: chunked into several calls", calls >= 3, `generateContent calls=${calls}`);
      check("stub model: AI result rendered", st.data && st.data.source === "ai", `source=${st.data && st.data.source}`);
      check("stub model: fourteen outputs after AI", st.sheets === 14, `sheets=${st.sheets}`);
      check("stub model: merged sections", st.data && st.data.sections >= 6, `sections=${st.data && st.data.sections}`);
      check("stub model: citations attached", st.data && st.data.sectionsWithSrc > 0, `withSrc=${st.data && st.data.sectionsWithSrc}`);
      check("stub model: last unit reached (canary)", st.cov && st.cov.canary === true, st.cov ? st.cov.canaryProbe : "");
      await s.shot("stub-ai-summary.png", "#sheet-sum");
      await s.shot("stub-ai-numbers.png", "#sheet-nums");
      // restore the real fetch for the next scenario
      await s.ev("location.reload(); 1");
      await sleep(2000);
    }

    // ---- 7 invalid key: real network call, local fallback kept ----
    {
      const st0 = await loadFixture("workshop.docx");
      await s.ev("document.getElementById('prov').value='gemini'; document.getElementById('prov').dispatchEvent(new Event('change')); document.getElementById('key').value='AIzaSyINVALID-TEST-KEY-0000000000'; 1");
      await s.ev("document.getElementById('go').click(); 1");
      const t0 = Date.now();
      let st = st0;
      while (Date.now() - t0 < 45000) {
        st = await s.ev(STATE);
        if (st.errVisible) break;
        await sleep(500);
      }
      check("invalid key: error shown with the model name", st.errVisible && /gemini-3\.8-flash/.test(st.err), st.err.slice(0, 90));
      check("invalid key: real reason shown", /API key not valid|API_KEY_INVALID/i.test(st.err), "");
      check("invalid key: local outputs stay on screen", st.sheets === 14, `sheets=${st.sheets}`);
      await s.shot("invalid-key.png", "#err");
    }

    // ---- 8 legacy format ----
    {
      const st = await loadFixture("legacy.doc");
      check("legacy.doc: clear warning", st.errVisible && /docx|PDF/.test(st.err), st.err.slice(0, 90));
      check("legacy.doc: nothing rendered", st.sheets === 0, `sheets=${st.sheets}`);
    }

    // ---- 9 untrusted document content ----
    {
      const st = await loadFixture("untrusted.docx");
      check("untrusted.docx: fourteen outputs", st.sheets === 14, `sheets=${st.sheets}`);
      check("untrusted.docx: no script ran", st.xss === 0, `window.__xss=${st.xss}`);
      const hasScriptTag = await s.ev("document.getElementById('sheet-sum').innerHTML.indexOf('<script') > -1");
      check("untrusted.docx: no script tag in the DOM", hasScriptTag === false, "");
      const showsText = await s.ev("document.getElementById('sheet-sum').textContent.indexOf('window.__xss=1') > -1");
      check("untrusted.docx: payload shown as plain text", showsText === true, "");
      await s.shot("untrusted-summary.png", "#sheet-sum");
    }

    // ---- 9b like-for-like series is charted ----
    {
      const st = await loadFixture("series.docx");
      check("series.docx: fourteen outputs", st.sheets === 14, `sheets=${st.sheets}`);
      check("series.docx: comparisons found", st.data && st.data.comparisons >= 2, `comparisons=${st.data && st.data.comparisons}`);
      const biggest = await s.ev("Math.max.apply(null, (state.data.comparisons || []).map(c => c.items.length))");
      check("series.docx: repeated-metric series has several points", biggest >= 3, `largest group=${biggest}`);
      const bars = await s.ev("!!document.querySelector('#sheet-info .bars')");
      check("series.docx: infographic draws the bars", bars === true, `bars=${bars}`);
      await s.shot("series-infographic.png", "#sheet-info");
      await s.shot("series-numbers.png", "#sheet-nums");
    }

    // ---- 10 exports still work ----
    {
      await loadFixture("workshop.docx");
      const png = await s.ev("capture(document.getElementById('sheet-sum')).then(c => c.width + 'x' + c.height).catch(e => 'ERR ' + e.message)");
      check("export: PNG capture", /^1800x\d+$/.test(String(png)), String(png));
      const pdf = await s.ev(`(async () => { const jsPDF = window.jspdf.jsPDF; const pdf = new jsPDF({unit:'pt',format:'a4'});
        const c = await capture(document.getElementById('sheet-nums'));
        pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 10, 10, 500, 300); return pdf.output('blob').size; })()`);
      check("export: PDF built", typeof pdf === "number" && pdf > 1000, `blob=${pdf}`);
    }

    const uncaught = s.events.filter((e) => e.method === "Runtime.exceptionThrown");
    check("no uncaught page exceptions", uncaught.length === 0, `${uncaught.length} thrown`);

    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    await writeFile(join(OUT, "results.json"), JSON.stringify(results, null, 2));
    ws.close();
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    chrome.kill("SIGKILL");
  }
}

main().catch((err) => { console.error("e2e crashed:", err); process.exitCode = 2; });
