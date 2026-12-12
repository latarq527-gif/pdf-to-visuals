#!/usr/bin/env node
/**
 * Dump what the page extracted from one fixture, as JSON, so a plain Python
 * script can score it against a reference key without a browser.
 *
 *   node tools/measure.mjs fixtures/workshop.docx /tmp/workshop.json
 */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const PAGE = "file://" + join(ROOT, "index.html");
const CHROME = process.env.CHROME || "google-chrome";
const PORT = 9300 + Math.floor(Math.random() * 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error("chrome did not start");
}

class Session {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result || {});
      }
    });
  }
  send(method, params = {}) { const id = ++this.id;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async ev(expression) { const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value; }
  async setFile(p) { const d = await this.send("DOM.getDocument", { depth: -1 });
    const n = await this.send("DOM.querySelector", { nodeId: d.root.nodeId, selector: "#file" });
    await this.send("DOM.setFileInputFiles", { files: [p], nodeId: n.nodeId }); }
}

const file = process.argv[2] || "fixtures/workshop.docx";
const out = process.argv[3] || "/tmp/measure.json";
const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
  `--remote-debugging-port=${PORT}`, "--window-size=1400,1100",
  `--user-data-dir=${join(tmpdir(), "measure-" + process.pid)}`, PAGE], { stdio: "ignore" });
try {
  const ws = new WebSocket(await target());
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const s = new Session(ws);
  await s.send("Page.enable"); await s.send("Runtime.enable"); await s.send("DOM.enable");
  await sleep(1000);
  await s.setFile(join(ROOT, file));
  let ok = false;
  for (let i = 0; i < 120; i++) {
    await sleep(400);
    ok = await s.ev("!!(window.state && state.nb && document.querySelectorAll('.sheet').length)");
    if (ok) break;
  }
  if (!ok) throw new Error("the page never rendered the outputs");
  const dump = await s.ev(`(() => { const nb = state.nb;
    return {
      file: state.name, kind: state.kind, units: state.units.length, chars: state.chars,
      outline: state.outline.map(o => o.title),
      table: nb.table.map(r => ({ type: r.type, value: r.value, context: r.context, src: r.src, quote: r.quote, ok: r.ok })),
      claims: nb.claims.map(c => ({ text: c.text, src: c.src, quote: c.quote, ok: c.ok })),
      reports: nb.reports.map(r => ({ id: r.id, lines: r.blocks.reduce((a, b) => a + b.items.length, 0), sources: r.sources.length })),
      reportText: nb.reports.map(r => r.blocks.map(b => b.h + ' | ' + b.items.map(i => i.text).join(' ~ ')).join(' || ')).join(' ### '),
      cardText: nb.cards.map(c => c.front + ' ~ ' + c.back).join(' || '),
      quizText: nb.quizItems.map(q => q.q + ' ~ ' + q.options[q.answer].text + ' ~ ' + q.explain.text).join(' || '),
      cards: nb.cards.length, quiz: nb.quizItems.length, slides: nb.slides.length,
      audio: Object.keys(nb.audio).map(k => ({ format: k, lines: nb.audio[k].lines.length })),
      stats: nbStats(nb.claims)
    }; })()`);
  await writeFile(out, JSON.stringify(dump, null, 1));
  console.log("wrote " + out + "  sheets/claims=" + dump.stats.ok + "/" + dump.stats.total);
} finally { chrome.kill("SIGKILL"); }
