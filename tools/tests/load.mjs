/**
 * How the page behaves under load, measured rather than promised.
 *
 *   node tools/tests/load.mjs
 *
 * The tool runs entirely in the browser, so there is no server to saturate: the
 * ceiling is the machine the reader is using. This script measures what that
 * costs on this machine: wall time and JavaScript heap for one document at 10,
 * 100, 500 and 1000 pages (plus a heavy 500-page file), then five conversions at
 * once in five tabs of the same browser. It also counts network calls during a
 * local conversion, to show nothing leaves the page.
 *
 * Numbers are printed as a table and written to tools/out/tests/load.json.
 */
import { spawn } from "node:child_process";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { textPdf } from "./pdf.mjs";
import { connect, PAGE, OUT, STATE, sleep, waitForJson } from "./cdp.mjs";

const run = promisify(execFile);
const CHROME = process.env.CHROME || "google-chrome";
const PORT = 9500 + Math.floor(Math.random() * 300);
const FIXTURES = join(OUT, "load");

/** RSS of the browser we started and every process it forked, in MB.
    Only our own tree, so another chrome on the machine does not leak in. */
async function chromeRss(rootPid) {
  try {
    const { stdout } = await run("ps", ["-eo", "pid,ppid,rss"]);
    const rows = stdout
      .split("\n")
      .slice(1)
      .map((l) => l.trim().split(/\s+/).map(Number))
      .filter((r) => r.length === 3);
    const children = new Map();
    for (const [pid, ppid, rss] of rows) {
      if (!children.has(ppid)) children.set(ppid, []);
      children.get(ppid).push({ pid, rss });
    }
    const byPid = new Map(rows.map(([pid, , rss]) => [pid, rss]));
    const tree = [rootPid];
    for (let i = 0; i < tree.length; i++) {
      for (const kid of children.get(tree[i]) || []) tree.push(kid.pid);
    }
    const kb = tree.reduce((sum, pid) => sum + (byPid.get(pid) || 0), 0);
    return Math.round(kb / 1024);
  } catch {
    return null;
  }
}

function pages(count, lines = 3) {
  const out = [];
  for (let i = 1; i <= count; i++) {
    const page = [`Section ${i}: field notes from the northern plots`];
    for (let l = 1; l < lines; l++) {
      page.push(
        `The crew recorded ${i * 3 + l} rows in plot ${i} and marked each seedling with a numbered tag. ` +
          `Keep the rows ${i} cm apart and water twice a week until the harvest, then weigh the yield.`,
      );
    }
    out.push(page);
  }
  return out;
}

async function makeFixtures() {
  await mkdir(FIXTURES, { recursive: true });
  const big = process.env.LOAD_BIG === "1";
  const made = big ? [
    { name: "5000-pages.pdf", pages: 5000, lines: 3 },
    { name: "10000-pages.pdf", pages: 10000, lines: 3 },
  ] : [
    { name: "2-pages.pdf", pages: 2, lines: 3 },
    { name: "10-pages.pdf", pages: 10, lines: 3 },
    { name: "100-pages.pdf", pages: 100, lines: 3 },
    { name: "500-pages.pdf", pages: 500, lines: 3 },
    { name: "1000-pages.pdf", pages: 1000, lines: 3 },
    { name: "500-pages-heavy.pdf", pages: 500, lines: 12 },
    { name: "2000-pages.pdf", pages: 2000, lines: 3 },
    { name: "2000-pages-heavy.pdf", pages: 2000, lines: 12 },
  ];
  const out = [];
  for (const spec of made) {
    const bytes = textPdf(pages(spec.pages, spec.lines));
    const path = join(FIXTURES, spec.name);
    await writeFile(path, bytes);
    out.push({ path, name: spec.name, pages: spec.pages, mb: +(bytes.length / 1048576).toFixed(2) });
  }
  return out;
}

async function metrics(session) {
  const m = await session.send("Performance.getMetrics");
  const get = (name) => (m.metrics || []).find((x) => x.name === name)?.value ?? null;
  let nodes = null;
  try {
    const d = await session.send("Memory.getDOMCounters");
    nodes = d.nodes ?? null;
  } catch {
    /* not every build answers */
  }
  return {
    heapMB: get("JSHeapUsedSize") !== null ? +(get("JSHeapUsedSize") / 1048576).toFixed(1) : null,
    heapTotalMB: get("JSHeapTotalSize") !== null ? +(get("JSHeapTotalSize") / 1048576).toFixed(1) : null,
    nodes,
    documents: get("Documents"),
  };
}

async function newTab() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(PAGE)}`, { method: "PUT" });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res2, rej) => {
    ws.addEventListener("open", res2);
    ws.addEventListener("error", rej);
  });
  const { Session } = await import("./cdp.mjs");
  const session = new Session(ws);
  await session.send("Page.enable");
  await session.send("Runtime.enable");
  await session.send("Log.enable");
  await session.send("DOM.enable");
  await session.send("Performance.enable");
  await sleep(900);
  return { session, ws };
}

/** Feed one file and watch it, sampling heap and DOM while it works. */
async function convert(session, file, { wait = 240000 } = {}) {
  // start from a clean page every time, and clear the file input so the same
  // document can be loaded twice in a row (the app only reacts to a change)
  await session.ev("document.getElementById('reset').click(); 1");
  await sleep(250);
  await session.ev("if (window.gc) { window.gc(); window.gc(); } 1");
  await sleep(150);
  const before = await metrics(session);
  // a 16ms heartbeat in the page: the biggest gap is the longest freeze the
  // reader would feel while the document is being turned into sheets
  await session.ev(`(() => {
    window.__beats = [];
    window.__beatTimer = setInterval(() => window.__beats.push(performance.now()), 16);
    return 1;
  })()`);
  const t0 = Date.now();
  await session.setFile(file);
  let peak = before.heapMB ?? 0;
  let st = null;
  while (Date.now() - t0 < wait) {
    st = await session.ev(STATE);
    const m = await metrics(session);
    if (m.heapMB !== null && m.heapMB > peak) peak = m.heapMB;
    if (st.sheets > 0 || st.errVisible) break;
    await sleep(120);
  }
  const ms = Date.now() - t0;
  const after = await metrics(session);
  const freeze = await session.ev(`(() => {
    clearInterval(window.__beatTimer);
    const b = window.__beats || [];
    let gap = 0;
    for (let i = 1; i < b.length; i++) gap = Math.max(gap, b[i] - b[i - 1]);
    return Math.round(gap);
  })()`);
  return {
    longestFreezeMs: freeze,
    ms,
    sheets: st?.sheets ?? 0,
    units: st?.units ?? 0,
    chars: st?.chars ?? 0,
    err: st?.err ?? "",
    heapBeforeMB: before.heapMB,
    heapPeakMB: +peak.toFixed(1),
    heapAfterMB: after.heapMB,
    nodes: after.nodes,
  };
}

async function main() {
  const fixtures = await makeFixtures();
  const results = { fixtures: fixtures.map((f) => ({ name: f.name, pages: f.pages, mb: f.mb })), single: [], concurrent: null, network: null };

  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "--js-flags=--expose-gc",
      `--remote-debugging-port=${PORT}`,
      "--window-size=1400,1000",
      `--user-data-dir=${join("/tmp", "p2v-load-" + process.pid)}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  try {
    await waitForJson(PORT);
    const rssIdle = await chromeRss(chrome.pid);

    // ---- one warm tab, one document at a time ----
    // the first conversion of a session also downloads pdf.js, mammoth and
    // JSZip, so it is measured once as "cold" and then kept out of the numbers
    const warm = await newTab();
    const small = fixtures[0].path;
    results.coldFirstRun = await convert(warm.session, small);
    results.single = [];
    for (const f of fixtures.filter((x) => x.name !== fixtures[0].name)) {
      const r = await convert(warm.session, f.path);
      r.file = f.name;
      r.mb = f.mb;
      results.single.push(r);
    }

    // five of the same document in a row, in that same warm tab
    if (!process.env.LOAD_BIG) {
      const file = fixtures.find((f) => f.name === "100-pages.pdf")?.path || fixtures[fixtures.length - 1].path;
      const runs = [];
      for (let i = 0; i < 5; i++) runs.push(await convert(warm.session, file));
      results.sequential = { runs: runs.map((r) => r.ms), totalMs: runs.reduce((a, r) => a + r.ms, 0) };
    }
    warm.ws.close();

    // ---- five at once, in five tabs of the same browser ----
    if (!process.env.LOAD_BIG) {
      const file = fixtures.find((f) => f.name === "100-pages.pdf")?.path || fixtures[fixtures.length - 1].path;
      const tabs = await Promise.all([1, 2, 3, 4, 5].map(() => newTab()));
      // warm every tab first, so the number is five conversions and not five
      // cold page loads racing to fetch the same libraries
      await Promise.all(tabs.map((t) => convert(t.session, fixtures[0].path)));
      const rssBefore = await chromeRss(chrome.pid);
      const t0 = Date.now();
      const runs = await Promise.all(tabs.map((t) => convert(t.session, file)));
      const totalMs = Date.now() - t0;
      const rssAfter = await chromeRss(chrome.pid);
      results.concurrent = {
        tabs: 5,
        file: "100-pages.pdf",
        totalMs,
        perTabMs: runs.map((r) => r.ms),
        sheets: runs.map((r) => r.sheets),
        heapAfterMB: runs.map((r) => r.heapAfterMB),
        heapSumMB: +runs.reduce((a, r) => a + (r.heapAfterMB || 0), 0).toFixed(1),
        rssBeforeMB: rssBefore,
        rssAfterMB: rssAfter,
      };
      tabs.forEach((t) => t.ws.close());
    }

    // ---- does anything leave the page in local mode? ----
    if (!process.env.LOAD_BIG) {
      const { session, ws } = await newTab();
      try {
        await session.ev(`(() => {
          window.__fetches = [];
          const real = window.fetch;
          window.fetch = function (u, o) { window.__fetches.push(String(u)); return real.apply(window, arguments); };
          window.__xhr = 0;
          const open = XMLHttpRequest.prototype.open;
          XMLHttpRequest.prototype.open = function () { window.__xhr++; return open.apply(this, arguments); };
          return 1;
        })()`);
        const r = await convert(session, fixtures[0].path);
        const net = await session.ev(`(() => ({
          fetches: window.__fetches,
          xhr: window.__xhr,
          resources: performance.getEntriesByType('resource').map(e => e.name)
        }))()`);
        results.network = {
          fetchesDuringConversion: net.fetches.length,
          xhrDuringConversion: net.xhr,
          resourcesLoaded: [...new Set(net.resources)].map((u) => u.replace(/^https?:\/\//, "").split("/")[0]),
          resourceCount: net.resources.length,
          sheets: r.sheets,
        };
      } finally {
        ws.close();
      }
    }

    results.rssIdleMB = rssIdle;
  } finally {
    chrome.kill("SIGKILL");
  }

  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "load.json"), JSON.stringify(results, null, 2));

  const os = await import("node:os");
  console.log(`\nmachine: ${os.cpus().length} core(s), ${Math.round(os.totalmem() / 1073741824 * 10) / 10} GB RAM, headless Chrome ${process.version}`);
  console.log("\nONE DOCUMENT AT A TIME (this machine, headless Chrome)");
  console.log("pages\tfile MB\tready s\tunits\tchars\theap before\tpeak\tafter\tnodes\tfreeze ms");
  for (const r of results.single) {
    console.log(
      [
        r.units || "-",
        r.mb,
        (r.ms / 1000).toFixed(2),
        r.units,
        r.chars,
        r.heapBeforeMB,
        r.heapPeakMB,
        r.heapAfterMB,
        r.nodes ?? "-",
        r.longestFreezeMs,
      ].join("\t"),
    );
  }
  console.log(`\ncold first conversion (downloads the libraries too): ${(results.coldFirstRun.ms / 1000).toFixed(2)}s, freeze ${results.coldFirstRun.longestFreezeMs}ms`);
  if (results.sequential) console.log(`five in a row in one tab: ${results.sequential.runs.map((m) => (m / 1000).toFixed(2)).join(" / ")} s, total ${(results.sequential.totalMs / 1000).toFixed(2)}s`);

  const c = results.concurrent;
  if (!c) { console.log("\nwrote " + join(OUT, "load.json")); return; }
  console.log("\nFIVE AT ONCE (5 tabs, same browser, 100-page PDF each)");
  console.log(`total ${(c.totalMs / 1000).toFixed(2)}s, per tab ${c.perTabMs.map((m) => (m / 1000).toFixed(2)).join(" / ")} s`);
  console.log(`sheets ${c.sheets.join(",")}, heap per tab ${c.heapAfterMB.join(",")} MB, heap sum ${c.heapSumMB} MB`);
  if (!results.network) { console.log("\nwrote " + join(OUT, "load.json")); return; }
  console.log("\nNETWORK DURING A LOCAL CONVERSION");
  console.log(JSON.stringify(results.network, null, 2));
  console.log("\nwrote " + join(OUT, "load.json"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
