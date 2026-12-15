/**
 * A headless-Chrome session over the DevTools protocol, no npm packages.
 *
 * This is the same mechanism tools/e2e.mjs uses, packaged so a test file can
 * open index.html once, feed it documents, read the app's state and close it.
 */
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "..", "..");
export const PAGE = "file://" + join(ROOT, "index.html");
export const OUT = join(ROOT, "tools", "out", "tests");

const CHROME = process.env.CHROME || "google-chrome";

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function waitForJson(port) {
  for (let i = 0; i < 150; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* chrome not up yet */
    }
    await sleep(200);
  }
  throw new Error("chrome did not expose a page target on port " + port);
}

export class Session {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else res(msg.result || {});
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
  /** Evaluate an expression in the page and return its value. */
  async ev(expression) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      throw new Error(
        "page exception: " +
          (r.exceptionDetails.exception?.description || r.exceptionDetails.text),
      );
    }
    return r.result?.value;
  }
  /** Hand a file to the page's <input type=file id="file">. */
  async setFile(path) {
    const doc = await this.send("DOM.getDocument", { depth: -1 });
    const node = await this.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#file" });
    await this.send("DOM.setFileInputFiles", { files: [path], nodeId: node.nodeId });
  }
  async screenshot(name) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    await mkdir(OUT, { recursive: true });
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(OUT, name), Buffer.from(data, "base64"));
  }
}

/** What the page currently reports about itself. */
export const STATE = `(() => ({
  kind: state.kind, units: state.units.length, chars: state.chars,
  outline: state.outline.length,
  sheets: document.querySelectorAll('.sheet').length,
  cover: document.getElementById('cover').textContent,
  err: document.getElementById('err').textContent,
  errVisible: !document.getElementById('err').classList.contains('hidden'),
  notice: document.getElementById('notice').textContent,
  meta: document.getElementById('meta').textContent,
  metaVisible: !document.getElementById('meta').classList.contains('hidden'),
  placeholder: document.getElementById('out').textContent,
  busy: !document.getElementById('prog').classList.contains('hidden'),
  data: state.data ? {
    source: state.data.source, sections: state.data.sections.length,
    rules: state.data.rules.length, numbers: state.data.numbers.length,
    dates: state.data.dates.length, quotes: state.data.quotes.length,
    comparisons: state.data.comparisons.length,
    sectionsWithSrc: state.data.sections.filter(s => s.src).length
  } : null,
  cov: state.coverage,
  text: state.text
}))()`;

/** Attach to the first page target on a running Chrome and enable the domains. */
export async function connect(port) {
  const wsUrl = await waitForJson(port);
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res);
    ws.addEventListener("error", rej);
  });
  const session = new Session(ws);
  await session.send("Page.enable");
  await session.send("Runtime.enable");
  await session.send("Log.enable");
  await session.send("DOM.enable");
  await session.send("Performance.enable");
  await sleep(1200);
  return { session, ws };
}

export async function launch() {
  const port = 9500 + Math.floor(Math.random() * 300);
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      `--remote-debugging-port=${port}`,
      "--window-size=1400,1000",
      `--user-data-dir=${join(tmpdir(), "p2v-tests-" + process.pid + "-" + port)}`,
      PAGE,
    ],
    { stdio: "ignore" },
  );

  const wsUrl = await waitForJson(port);
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res);
    ws.addEventListener("error", rej);
  });
  const session = new Session(ws);
  await session.send("Page.enable");
  await session.send("Runtime.enable");
  await session.send("Log.enable");
  await session.send("DOM.enable");
  await sleep(1200);

  return {
    session,
    async close() {
      try {
        ws.close();
      } catch {
        /* already gone */
      }
      chrome.kill("SIGKILL");
    },
  };
}

/** Reset the page, feed it one file, wait until it either renders or reports an error. */
export async function loadFile(session, path, { wait = 90000 } = {}) {
  await session.ev("document.getElementById('reset').click(); 1");
  await sleep(250);
  await session.setFile(path);
  const t0 = Date.now();
  while (Date.now() - t0 < wait) {
    const st = await session.ev(STATE);
    if (st.sheets > 0 || st.errVisible) return st;
    await sleep(250);
  }
  return await session.ev(STATE);
}
