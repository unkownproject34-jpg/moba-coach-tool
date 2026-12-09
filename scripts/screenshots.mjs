// Refreshes the signed-in screenshots in docs/screenshots with headless Edge (or Chrome).
// Needs the dev server (`npm run dev`) and the demo data: `npm run demo:seed`, then `npm run demo:user`.
// The demo password is read from .env (DEMO_PASSWORD) and is never printed.
// Usage: node scripts/screenshots.mjs      (EDGE_PATH or CHROME_PATH overrides the browser location)
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.SCREENSHOT_BASE ?? "http://localhost:3000";
const PORT = 9333;
const API_BASE = process.env.SCREENSHOT_API ?? "http://127.0.0.1:3000";
const EMAIL = "demo@moba.test";
const BROWSERS = [
  process.env.EDGE_PATH,
  process.env.CHROME_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].filter((p) => p && existsSync(p));

const password = (() => {
  const m = readFileSync(".env", "utf8").match(/^DEMO_PASSWORD=(.*)$/m);
  if (!m) throw new Error("DEMO_PASSWORD is missing in .env. Run: npm run demo:user");
  return m[1].trim();
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      return await (await fetch(url)).json();
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`timed out waiting for ${url}`);
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  };
  const ready = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("CDP connection failed"));
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ready, send, close: () => ws.close() };
}

async function main() {
  const browserPath = BROWSERS[0];
  if (!browserPath) throw new Error("No Edge or Chrome found. Set EDGE_PATH or CHROME_PATH.");
  const profile = mkdtempSync(join(tmpdir(), "moba-shots-"));
  const child = spawn(
    browserPath,
    ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "about:blank"],
    { stdio: "ignore" },
  );
  try {
    const version = await waitFor(`http://127.0.0.1:${PORT}/json/version`);
    void version;
    const targets = await waitFor(`http://127.0.0.1:${PORT}/json/list`);
    const page = targets.find((t) => t.type === "page");
    const cdp = connect(page.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });

    const evaluate = async (expression) => (await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
    // Wait until the page has finished loading its data (dev mode compiles pages on first use).
    const open = async (path) => {
      await cdp.send("Page.navigate", { url: `${BASE}${path}` });
      await sleep(1500);
      for (let i = 0; i < 120 && (await evaluate('document.body.innerText.includes("Yükleniyor")')); i++) await sleep(500);
      await sleep(1000);
    };
    const shot = async (file) => {
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(join("docs", "screenshots", file), Buffer.from(data, "base64"));
      console.log("saved", `docs/screenshots/${file}`);
    };

    // Sign in through the normal login form. The first dev-mode load can be slow, so wait for the form.
    await open("/login");
    for (let i = 0; i < 60 && !(await evaluate('!!document.querySelector("input[name=\"email\"]")')); i++) await sleep(500);
    await evaluate(`(() => {
      const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
      set(document.querySelector('input[name="email"]'), ${JSON.stringify(EMAIL)});
      set(document.querySelector('input[name="password"]'), ${JSON.stringify(password)});
      document.querySelector("form button").click();
      return true;
    })()`);
    await sleep(3000);
    const { cookies } = await cdp.send("Network.getCookies", { urls: [BASE] });
    const cookie = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    const api = async (path) => {
      const r = await fetch(API_BASE + path, { headers: { cookie } }); // the cookie is sent by hand: Node resolves localhost to IPv6
      return { status: r.status, body: await r.text() };
    };
    const res = await api("/api/teams");
    if (res.status !== 200) throw new Error(`GET /api/teams returned ${res.status}: the demo sign-in did not work`);
    const teams = JSON.parse(res.body);
    const fixture = Array.isArray(teams) ? teams.find((t) => t.name === "FIXTURE") : null;
    if (!fixture) throw new Error('No FIXTURE team for the demo user. Run: npm run demo:seed, then npm run demo:user');

    const base = `/teams/${fixture.id}`;
    await open(base);
    await shot("dashboard.png");
    await open(`${base}/comp-lab`);
    await shot("comp-lab-input.png");
    await open(`${base}/builder`);
    // Apply the "early dragon" starting point and run the builder, so the shot shows results.
    await evaluate(`(() => {
      const sel = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.value === "early-dragon"));
      if (sel) { sel.value = "early-dragon"; sel.dispatchEvent(new Event("change", { bubbles: true })); }
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Kompozisyon bul"));
      if (btn) btn.click();
      return Boolean(btn);
    })()`);
    await sleep(1500);
    const found = await evaluate(`(() => {
      const h = [...document.querySelectorAll("h2")].find((x) => /geçerli kompozisyon|bulunamadı/.test(x.textContent));
      if (h) h.scrollIntoView({ block: "start" });
      return h ? h.textContent : null;
    })()`);
    console.log("builder results heading:", found);
    console.log("builder page errors:", await evaluate(`[...document.querySelectorAll(".text-rose-300, .text-amber-300")].map((x) => x.textContent).join(" | ")`));
    await sleep(500);
    await shot("builder.png");
    // Optional hand-off check (writes a saved comp to the dev database): SCREENSHOT_CHECK_OPEN=1
    if (process.env.SCREENSHOT_CHECK_OPEN === "1") {
      await evaluate(`(() => {
        const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("Comp Lab'de aç"));
        if (b) b.click();
      })()`);
      for (let i = 0; i < 40 && !(await evaluate('location.pathname.endsWith("/comp-lab")')); i++) await sleep(500);
      await sleep(2000);
      console.log("open in comp lab ->", await evaluate("location.pathname + location.search"));
      console.log("comp lab shows picks:", await evaluate('document.body.innerText.includes("Renekton") || document.body.innerText.includes("Lee Sin")'));
    }
    await open(`${base}/draft`);
    await shot("draft-board.png");
    await open(`${base}/saved`);
    await shot("saved.png");
    await open(`${base}/reports`);
    await shot("reports.png");
    await open(`${base}/playbook`);
    // Open the first saved comp so the shot shows a game plan, not the empty prompt.
    await evaluate(`[...document.querySelectorAll("ul button")][0]?.click()`);
    await sleep(1500);
    await shot("playbook.png");
    await open(`${base}/admin/aggregate`);
    await shot("aggregate-admin.png");
    await open("/champions");
    await shot("champions.png");

    cdp.close();
  } finally {
    child.kill();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
