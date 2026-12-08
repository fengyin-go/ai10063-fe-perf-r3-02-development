// 场景 1：390×844 直开静态反馈台 → 切到合同列表；1280×800 复测；
// 独立发布后验证两个入口的 CSS 请求互不含对方专属样式；既有 /desk/ 同样接入。
import { api } from "../lib/api.mjs";
import { attachRequestCollector, newViewportContext, waitStyleDataset } from "../lib/browser.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:8011";

function classifyCss(url) {
  if (url.includes("/api/delivery/assets/feedback/")) return "feedback-release";
  if (url.includes("/api/delivery/assets/contract/")) return "contract-release";
  if (url.includes("/desk/desk.css")) return "legacy-desk-fallback";
  if (url.includes("/portal.css") || url.includes("/release/console.css")) return "console-chrome";
  return "other";
}

export default async function scenarioViewportIsolation({ browser, report, section }) {
  const check = (name, cond, detail) => report.check(name, cond, detail, section);
  await api("/drill/reset", { method: "POST" });

  // --------------------------------------------------------------- 390×844 直开反馈台
  const ctx390 = await newViewportContext(browser, 390, 844);
  const fbPage = await ctx390.newPage();
  const fbCol = attachRequestCollector(fbPage);
  await fbPage.goto(`${BASE}/feedback/`, { waitUntil: "networkidle" });
  const fbStyle = await waitStyleDataset(fbPage, "1.0.0");
  await fbPage.waitForTimeout(300);
  const fbCss = fbCol.cssUrls();
  check("390 反馈台直开：样式数据集为 feedback@1.0.0/layout-1/16px",
    fbStyle.version === "1.0.0" && fbStyle.layout === "feedback-layout-1" && fbStyle.fontPx === "16", fbStyle);
  check("390 反馈台直开：仅请求 1 个 CSS 资源且为 feedback 渠道包",
    fbCss.length === 1 && classifyCss(fbCss[0]) === "feedback-release" && fbCss[0].includes("/feedback/1.0.0/feedback.css"),
    { css: fbCss });
  check("390 反馈台直开：未请求合同渠道专属样式",
    !fbCss.some((u) => u.includes("/assets/contract/") || u.includes("channel=contract")), { css: fbCss });
  check("390 反馈台 CSS 响应均为 200", fbCol.cssStatus().every((r) => r.status === 200), fbCol.cssStatus());
  await report.shot(fbPage, "01-feedback-direct-390", section);

  // --------------------------------------------------------------- 点击切换到合同列表
  const navIndex = fbCol.requests.length;
  await fbPage.click('a[data-nav="contracts"]');
  await fbPage.waitForURL("**/contracts/", { timeout: 10000 });
  await fbPage.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  const ctStyle390 = await waitStyleDataset(fbPage, "1.0.0");
  await fbPage.waitForTimeout(300);
  const navCss = fbCol.requests.slice(navIndex).filter((r) => /\.css(\?|$)/i.test(r.url)).map((r) => r.url);
  check("390 切换到合同列表：加载 contract@1.0.0/layout-1",
    ctStyle390.version === "1.0.0" && ctStyle390.layout === "contract-layout-1", ctStyle390);
  check("390 切换后：只请求合同渠道样式，不取反馈台样式",
    navCss.length === 1 && classifyCss(navCss[0]) === "contract-release" && navCss[0].includes("/contract/1.0.0/contract.css")
      && !navCss.some((u) => u.includes("/assets/feedback/")), { css: navCss });
  await report.shot(fbPage, "02-contracts-switch-390", section);
  await ctx390.close();

  // --------------------------------------------------------------- 1280×800 复测直开隔离
  const ctx1280 = await newViewportContext(browser, 1280, 800);
  const fb1280 = await ctx1280.newPage();
  const col1280 = attachRequestCollector(fb1280);
  await fb1280.goto(`${BASE}/feedback/`, { waitUntil: "networkidle" });
  const s1280 = await waitStyleDataset(fb1280, "1.0.0");
  const css1280 = col1280.cssUrls();
  check("1280 反馈台直开：仅 feedback@1.0.0 样式",
    css1280.length === 1 && css1280[0].includes("/feedback/1.0.0/") && !css1280.some((u) => u.includes("contract")),
    { style: s1280, css: css1280 });
  await report.shot(fb1280, "03-feedback-direct-1280", section);

  const ct1280 = await ctx1280.newPage();
  const ctCol = attachRequestCollector(ct1280);
  await ct1280.goto(`${BASE}/contracts/`, { waitUntil: "networkidle" });
  await ct1280.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  const ctS = await waitStyleDataset(ct1280, "1.0.0");
  const ctCss = ctCol.cssUrls();
  check("1280 合同列表直开：仅 contract@1.0.0 样式且无反馈样式",
    ctCss.length === 1 && ctCss[0].includes("/contract/1.0.0/") && !ctCss.some((u) => u.includes("/assets/feedback/")),
    { style: ctS, css: ctCss });
  await report.shot(ct1280, "04-contracts-direct-1280", section);

  // --------------------------------------------------------------- 独立发布：反馈 1.1.0（字号列车）+ 合同 2.0.0（布局换位）
  const pubFb = await api("/channels/feedback/publish", { method: "POST", body: { version: "1.1.0", actor: "verify" } });
  check("发布 feedback@1.1.0 成功，兼容判定 compatible（纯字号）",
    pubFb.active.version === "1.1.0" && pubFb.compat.verdict === "compatible", { verdict: pubFb.compat.verdict });
  const pubCtGate = await api("/channels/contract/publish", { method: "POST", body: { version: "2.0.0" } })
    .then(() => ({ blocked: false })).catch((e) => ({ blocked: true, code: e.code, status: e.status }));
  check("合同 2.0.0 布局换位发布先被兼容门拦截并要求确认",
    pubCtGate.blocked === true && pubCtGate.code === "LAYOUT_CHANGE_CONFIRM_REQUIRED", pubCtGate);
  const pubCt = await api("/channels/contract/publish", {
    method: "POST", body: { version: "2.0.0", confirmLayoutChange: true, actor: "verify" },
  });
  check("确认后发布 contract@2.0.0 成功，兼容判定 layout-changed",
    pubCt.active.version === "2.0.0" && pubCt.compat.verdict === "layout-changed" && pubCt.compat.migrationRequired === true,
    { verdict: pubCt.compat.verdict });
  check("两个渠道发布互不影响：反馈 active=1.1.0，合同 active=2.0.0",
    (await api("/channels/feedback")).active.version === "1.1.0" &&
    (await api("/channels/contract")).active.version === "2.0.0", {});

  // 新发布后用两个真实视口新开页面核对请求隔离
  const ctx390b = await newViewportContext(browser, 390, 844);
  const fbNewPage = await ctx390b.newPage();
  const fbNewCol = attachRequestCollector(fbNewPage);
  await fbNewPage.goto(`${BASE}/feedback/`, { waitUntil: "networkidle" });
  const fbNewS = await waitStyleDataset(fbNewPage, "1.1.0");
  const fbNewCss = fbNewCol.cssUrls();
  check("发布后 390 反馈台取 feedback@1.1.0（18px 公共字号）且无合同样式",
    fbNewS.fontPx === "18" && fbNewCss.length === 1 && fbNewCss[0].includes("/feedback/1.1.0/") &&
    !fbNewCss.some((u) => u.includes("/contract/")), { style: fbNewS, css: fbNewCss });
  await report.shot(fbNewPage, "05-feedback-v110-font18-390", section);

  const ctNew = await ctx1280.newPage();
  const ctNewCol = attachRequestCollector(ctNew);
  await ctNew.goto(`${BASE}/contracts/`, { waitUntil: "networkidle" });
  await ctNew.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  const ctNewS = await waitStyleDataset(ctNew, "2.0.0");
  const ctNewCss = ctNewCol.cssUrls();
  check("发布后 1280 合同列表取 contract@2.0.0/layout-2 且无反馈样式",
    ctNewS.layout === "contract-layout-2" && ctNewCss.length === 1 && ctNewCss[0].includes("/contract/2.0.0/") &&
    !ctNewCss.some((u) => u.includes("/feedback/")), { style: ctNewS, css: ctNewCss });
  await report.shot(ctNew, "06-contracts-v200-swapped-1280", section);
  await ctx390b.close();
  await ctx1280.close();

  // --------------------------------------------------------------- 既有 /desk/ 静态反馈台接入同一渠道
  const ctxDesk = await newViewportContext(browser, 390, 844);
  const deskPage = await ctxDesk.newPage();
  const deskCol = attachRequestCollector(deskPage);
  await deskPage.goto(`${BASE}/desk/`, { waitUntil: "networkidle" });
  await deskPage.waitForFunction(() => document.documentElement.dataset.styleVersion === "1.1.0", { timeout: 15000 });
  await deskPage.waitForTimeout(400);
  const deskCss = deskCol.cssUrls();
  check("既有 /desk/ 反馈台经 style-loader 切到 feedback@1.1.0 版本包",
    deskCss.some((u) => u.includes("/api/delivery/assets/feedback/1.1.0/feedback.css")), { css: deskCss });
  check("/desk/ 全部 CSS 请求均属反馈台（本地 desk.css 兜底或 feedback 包），无合同样式",
    deskCss.every((u) => classifyCss(u) === "feedback-release" || classifyCss(u) === "legacy-desk-fallback") &&
    !deskCss.some((u) => u.includes("/contract/")), { css: deskCss });
  await report.shot(deskPage, "07-legacy-desk-delivery-390", section);
  await ctxDesk.close();

  // --------------------------------------------------------------- 独立回滚
  const rbFb = await api("/channels/feedback/rollback", { method: "POST", body: { version: "1.0.0" } });
  const rbCt = await api("/channels/contract/rollback", { method: "POST", body: { version: "1.0.0" } });
  check("两个渠道可分别回滚到 1.0.0，互不影响",
    rbFb.active.version === "1.0.0" && rbCt.active.version === "1.0.0" &&
    (await api("/channels/feedback")).active.version === "1.0.0" &&
    (await api("/channels/contract")).active.version === "1.0.0",
    { feedback: rbFb.active.version, contract: rbCt.active.version });

  report.evidence.put("scenario1_cssIsolation", {
    feedback390Direct: fbCss,
    contracts390AfterSwitch: navCss,
    feedback1280Direct: css1280,
    contracts1280Direct: ctCss,
    feedbackAfterPublish: fbNewCss,
    contractAfterPublish: ctNewCss,
    legacyDesk: deskCss,
  });
}
