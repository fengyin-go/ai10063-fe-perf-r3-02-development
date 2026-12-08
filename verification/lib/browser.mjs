// Playwright 启动与测量辅助。
// 本机（无 root 的 arm64 容器）通过 apt-get download + dpkg-deb -x 把 Chromium
// 依赖解到 /home/node/chrome-libs/root，启动时注入 LD_LIBRARY_PATH；
// 在已安装系统依赖的常规环境中该目录不存在，直接使用系统库。
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const EXTRA_LIB_ROOT = "/home/node/chrome-libs/root";

export function extraLibraryPath() {
  if (!fs.existsSync(EXTRA_LIB_ROOT)) return process.env.LD_LIBRARY_PATH || "";
  const dirs = [];
  const walk = (dir, depth) => {
    if (depth > 4) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const full = path.join(dir, ent.name);
      if (ent.name === "aarch64-linux-gnu" || ent.name === "lib") dirs.push(full);
      walk(full, depth + 1);
    }
  };
  walk(EXTRA_LIB_ROOT, 0);
  return [...new Set(dirs), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":");
}

export async function launchBrowser() {
  const libPath = extraLibraryPath();
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    ...(libPath ? { env: { ...process.env, LD_LIBRARY_PATH: libPath } } : {}),
  });
  return browser;
}

export async function newViewportContext(browser, width, height) {
  return browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: "zh-CN",
  });
}

/** 采集页面生命周期内的全部请求；css() 仅返回样式资源请求。 */
export function attachRequestCollector(page) {
  const requests = [];
  const responses = [];
  const handler = (req) => {
    try {
      requests.push({ url: req.url(), method: req.method(), resourceType: req.resourceType() });
    } catch { /* ignore */ }
  };
  const respHandler = (res) => {
    try { responses.push({ url: res.url(), status: res.status() }); } catch { /* ignore */ }
  };
  page.on("request", handler);
  page.on("response", respHandler);
  return {
    requests,
    responses,
    detach: () => { page.off("request", handler); page.off("response", respHandler); },
    css: () => requests.filter((r) => /\.css(\?|$)/i.test(r.url)),
    cssUrls: () => requests.filter((r) => /\.css(\?|$)/i.test(r.url)).map((r) => r.url),
    cssStatus: () => responses.filter((r) => /\.css(\?|$)/i.test(r.url)),
    phaseFrom(index) { return requests.slice(index); },
  };
}

export async function waitStyleDataset(page, version, timeout = 15000) {
  await page.waitForFunction(
    (v) => document.documentElement.dataset.styleVersion === v,
    version,
    { timeout },
  );
  return page.evaluate(() => ({
    version: document.documentElement.dataset.styleVersion,
    layout: document.documentElement.dataset.layoutVersion,
    fontPx: document.documentElement.dataset.fontBasePx,
    linkHref: document.getElementById("delivery-style-link")?.href || null,
  }));
}

/** 测量动作条两个按钮的几何位置与中心点命中目标。 */
export async function measureActions(page) {
  return page.evaluate(() => {
    const bar = document.getElementById("form-actions");
    if (bar) bar.scrollIntoView({ block: "center", inline: "center" });
    const out = {};
    for (const action of ["cancel", "submit-confirm"]) {
      const el = document.querySelector(`[data-action="${action}"]`);
      if (!el) { out[action] = null; continue; }
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const top = document.elementFromPoint(cx, cy);
      const hitAction = top ? (top.closest?.("[data-action]")?.getAttribute("data-action") || top.tagName) : null;
      const cs = getComputedStyle(el);
      out[action] = {
        rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
        center: { x: Math.round(cx), y: Math.round(cy) },
        hitAction,
        hitMatches: hitAction === action,
        order: cs.order,
        disabled: el.disabled,
        visible: r.width > 0 && r.height > 0,
      };
    }
    out.viewport = { width: window.innerWidth, height: window.innerHeight };
    out.fontBasePx = getComputedStyle(document.documentElement).fontSize;
    const c = out.cancel;
    const s = out["submit-confirm"];
    if (c && s) {
      out.visualOrder = c.center.x < s.center.x ? ["cancel", "submit-confirm"] : ["submit-confirm", "cancel"];
      out.swappedRelativeToOld = out.visualOrder[0] === "submit-confirm";
      out.buttonCenterDeltaX = Math.round(s.center.x - c.center.x);
    }
    return out;
  });
}

export async function measureFieldRects(page) {
  return page.evaluate(() => {
    const keys = ["contractName", "signatories", "signDate", "amount", "manager", "notes"];
    return keys.map((k) => {
      const el = document.querySelector(`[data-field="${k}"]`);
      const r = el.getBoundingClientRect();
      return { key: k, x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
    });
  });
}

/** 注入 CLS 观察器，返回收集句柄；随后可调用 page.evaluate 切换样式。 */
export async function installClsObserver(page) {
  await page.evaluate(() => {
    window.__clsEntries = [];;
    if (window.__clsObserver) window.__clsObserver.disconnect();
    window.__clsObserver = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) window.__clsEntries.push({ value: e.value, sources: (e.sources || []).map((s) => ({ node: s.node?.getAttribute?.("data-action") || s.node?.tagName })) });
      }
    });
    window.__clsObserver.observe({ type: "layout-shift", buffered: true });
  });
}
export async function readCls(page) {
  return page.evaluate(() => {
    const entries = window.__clsEntries || [];
    return { count: entries.length, cls: Number(entries.reduce((a, e) => a + e.value, 0).toFixed(4)), entries };
  });
}

/** 在合同工作台按给定顺序填写字段（触发 focusin 焦点序列），并立即落盘。 */
export async function fillContractFields(page, fields, order) {
  const seq = order || Object.keys(fields);
  for (const key of seq) {
    const value = fields[key];
    if (value === undefined || value === null) continue;
    await page.fill(`#f-${key}`, String(value));
    await page.waitForTimeout(40);
  }
  await page.evaluate(async () => { await window.__contractApp.flushSave(); });
  await page.waitForFunction(
    () => /已保存/.test(document.getElementById("save-state")?.textContent || ""),
    { timeout: 8000 },
  );
}

/** 通用：甲在 390 旧窗新建草稿并填写。返回 draftId。 */
export async function jiaCreateAndFill(page, fields, focusOrder) {
  await page.goto(`${process.env.BASE_URL || "http://127.0.0.1:8011"}/contracts/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  await waitStyleDataset(page, "1.0.0");
  await page.click("#new-draft-btn");
  await page.waitForSelector("#draft-id-label", { timeout: 10000 });
  const draftId = await page.getAttribute("#draft-id-label", "data-draft-id").catch(() => null);
  const idText = await page.textContent("#draft-id-label");
  const id = (idText.match(/D-\d+/) || [])[0];
  if (!id) throw new Error("未取得新建草稿 ID：" + idText);
  await fillContractFields(page, fields, focusOrder);
  return id;
}

/** 乙在指定视口页面打开草稿（默认取当前 active 样式，即新版）。 */
export async function yiOpenDraft(contextOrPage, draftId, { width, height, pin } = {}) {
  const page = contextOrPage.isPage?.() ? contextOrPage : await contextOrPage.newPage();
  const url = new URL(`/contracts/`, process.env.BASE_URL || "http://127.0.0.1:8011");
  url.searchParams.set("draft", draftId);
  url.searchParams.set("actor", "yi");
  if (pin) url.searchParams.set("pin", pin);
  await page.goto(url.toString(), { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  return page;
}

/** 乙执行升级接手 + 全字段核对 + 领取新许可（UI 点击）。 */
export async function yiTakeoverAndVerify(page) {
  await page.click("#takeover-btn");
  await page.waitForFunction(
    () => document.querySelector("#verify-box") && !document.getElementById("verify-box").hidden,
    { timeout: 10000 },
  );
  await page.waitForTimeout(150);
  const boxes = page.locator("[data-verify-field]");
  const count = await boxes.count();
  for (let i = 0; i < count; i += 1) {
    const box = boxes.nth(i);
    if (!(await box.isChecked())) await box.check();
  }
  await page.click("#verify-btn");
  await page.waitForFunction(
    () => /乙已获新许可|现在可以提交|领取/.test(document.getElementById("workflow-actions")?.textContent || "") ||
      !!document.querySelector('.authority-banner.ok'),
    { timeout: 10000 },
  );
  await page.waitForTimeout(200);
}

export async function clickSubmitAndWaitResponse(page, { timeout = 15000 } = {}) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes("/api/delivery/drafts/") && r.url().endsWith("/submit") || r.url().includes("/submit?"),
      { timeout },
    ).catch(() => null),
    page.click("#submit-btn"),
  ]);
  return response ? { status: response.status(), json: await response.json().catch(() => null) } : null;
}
