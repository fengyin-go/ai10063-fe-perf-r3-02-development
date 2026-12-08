// 场景 2：切换新旧发布后在 390×844 与 1280×800 真实视口核对
// 按钮视觉顺序/中心点命中/真实点击目标、布局偏移(CLS 与 rect 位移)，
// 以及样式切换/回滚全程不丢在办字段与焦点序列；发布走发布席控制台 UI。
import { api, apiRaw } from "../lib/api.mjs";
import {
  attachRequestCollector, fillContractFields, installClsObserver,
  measureActions, newViewportContext, readCls, waitStyleDataset,
} from "../lib/browser.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:8011";

const FIELDS = {
  contractName: "几何核验合同 · 新旧布局切换",
  signatories: "甲登记处 / 乙接手公司",
  signDate: "2026-12-08",
  amount: "860000",
  manager: "周岚",
  notes: "布局偏移与点击目标核验备注",
};
const FOCUS_ORDER = ["contractName", "signDate", "signatories", "manager", "amount", "notes"];

export default async function scenarioGeometry({ browser, report, section }) {
  const check = (name, cond, detail) => report.check(name, cond, detail, section);
  await api("/drill/reset", { method: "POST" });

  // ---------------- 390：甲的旧窗新建草稿、填写并保存焦点序列
  const ctx = await newViewportContext(browser, 390, 844);
  const jiaPage = await ctx.newPage();
  const jiaCol = attachRequestCollector(jiaPage);
  await jiaPage.goto(`${BASE}/contracts/`, { waitUntil: "domcontentloaded" });
  await jiaPage.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  await waitStyleDataset(jiaPage, "1.0.0");
  await jiaPage.click("#new-draft-btn");
  await jiaPage.waitForFunction(() => /D-\d+/.test(document.getElementById("draft-id-label")?.textContent || ""), { timeout: 10000 });
  const draftId = (await jiaPage.textContent("#draft-id-label")).match(/D-\d+/)[0];
  await fillContractFields(jiaPage, FIELDS, FOCUS_ORDER);

  const saved = await api(`/drafts/${draftId}`);
  check("草稿字段已全部保存到登记服务",
    FOCUS_ORDER.every((k) => saved.draft.fields[k] === FIELDS[k]), { fields: saved.draft.fields });
  check("焦点序列按填写顺序保存，最后焦点为 notes",
    JSON.stringify(saved.draft.focusTrail) === JSON.stringify(FOCUS_ORDER) && saved.draft.lastFocused === "notes",
    { focusTrail: saved.draft.focusTrail, lastFocused: saved.draft.lastFocused });

  const m1_390 = await measureActions(jiaPage);
  check("390 旧布局 1.0.0：视觉顺序为 [取消, 提交确认]，两按钮中心点均命中自身",
    JSON.stringify(m1_390.visualOrder) === JSON.stringify(["cancel", "submit-confirm"]) &&
    m1_390.cancel.hitMatches && m1_390["submit-confirm"].hitMatches, m1_390);
  check("390 旧布局按钮为足够大的真实点击目标（≥44px 高）",
    m1_390.cancel.rect.height >= 44 && m1_390["submit-confirm"].rect.height >= 44,
    { cancel: m1_390.cancel.rect, submit: m1_390["submit-confirm"].rect });
  await report.shot(jiaPage, "08-geo-draft-v1-390", section);

  // ---------------- 发布席控制台 UI 发布 contract@2.0.0（含布局确认勾选）
  const relPage = await ctx.newPage();
  await relPage.goto(`${BASE}/release/`, { waitUntil: "domcontentloaded" });
  await relPage.waitForSelector("#channel-card-contract", { timeout: 15000 });
  await relPage.check("#confirm-layout-contract");
  await relPage.click('[data-action="publish-version"][data-channel="contract"][data-version="2.0.0"]');
  await relPage.waitForFunction(
    () => !document.getElementById("console-alert")?.hidden && /已发布/.test(document.getElementById("console-alert")?.textContent || ""),
    { timeout: 10000 },
  );
  const channelAfterPublish = await api("/channels/contract");
  check("发布席 UI 完成 contract 2.0.0 发布，活跃指针=2.0.0/layout-2",
    channelAfterPublish.active.version === "2.0.0" && channelAfterPublish.active.layoutVersion === "contract-layout-2",
    { alert: await relPage.textContent("#console-alert") });
  await report.shot(relPage, "09-release-console-publish-2", section);

  // ---------------- 390 新布局页面（无 pin，取 active 2.0.0），字段与焦点恢复
  const v2Page = await ctx.newPage();
  const v2Col = attachRequestCollector(v2Page);
  await v2Page.goto(`${BASE}/contracts/?draft=${draftId}&actor=jia`, { waitUntil: "domcontentloaded" });
  await v2Page.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  const s2 = await waitStyleDataset(v2Page, "2.0.0");
  await v2Page.waitForFunction(() => {
    const el = document.activeElement;
    return el && el.dataset && el.dataset.field === "notes";
  }, { timeout: 8000 }).catch(() => {});
  const restoredValues = await v2Page.evaluate((keys) => Object.fromEntries(keys.map((k) => [k, document.getElementById(`f-${k}`).value])), FOCUS_ORDER);
  const focusedAfterReload = await v2Page.evaluate(() => document.activeElement?.dataset?.field || null);
  check("390 切到新布局后六个字段值全部恢复（不丢在办字段）",
    FOCUS_ORDER.every((k) => restoredValues[k] === FIELDS[k]), { restoredValues });
  check("390 切版重载后恢复最后焦点字段 notes", focusedAfterReload === "notes", { focusedAfterReload });
  const m2_390 = await measureActions(v2Page);
  check("390 新布局 2.0.0：视觉顺序互换为 [提交确认, 取消]，中心点命中正确",
    JSON.stringify(m2_390.visualOrder) === JSON.stringify(["submit-confirm", "cancel"]) &&
    m2_390.cancel.hitMatches && m2_390["submit-confirm"].hitMatches, m2_390);
  check("390 新布局页面只请求 contract/2.0.0 样式，无 feedback 样式",
    v2Col.cssUrls().length === 1 && v2Col.cssUrls()[0].includes("/contract/2.0.0/") &&
    !v2Col.cssUrls().some((u) => u.includes("/feedback/")), v2Col.cssUrls());
  const yiButtonsHiddenForJia = await v2Page.evaluate(() => {
    const h = document.getElementById("request-handover-btn");
    const t = document.getElementById("takeover-btn");
    return {
      handoverHiddenAttr: h.hidden,
      takeoverHiddenAttr: t.hidden,
      handoverDisplay: getComputedStyle(h).display,
      takeoverDisplay: getComputedStyle(t).display,
    };
  });
  check("甲视角下乙专属交接/接手按钮被 [hidden] 正确隐藏（CSS 不覆盖 hidden）",
    yiButtonsHiddenForJia.handoverHiddenAttr === true && yiButtonsHiddenForJia.takeoverHiddenAttr === true &&
    yiButtonsHiddenForJia.handoverDisplay === "none" && yiButtonsHiddenForJia.takeoverDisplay === "none",
    yiButtonsHiddenForJia);
  await report.shot(v2Page, "10-geo-v2-swapped-390", section);

  // ---------------- 页内样式切换测量布局偏移（CLS + 按钮位移）
  await installClsObserver(v2Page);
  await v2Page.evaluate(() => window.__contractApp.switchStyle("1.0.0"));
  await v2Page.waitForTimeout(600);
  const clsToV1 = await readCls(v2Page);
  const m1back_390 = await measureActions(v2Page);
  check("390 页内回切 1.0.0：顺序恢复 [取消, 提交确认]",
    JSON.stringify(m1back_390.visualOrder) === JSON.stringify(["cancel", "submit-confirm"]), m1back_390);
  await v2Page.evaluate(() => { window.__clsEntries = []; });
  await v2Page.evaluate(() => window.__contractApp.switchStyle("2.0.0"));
  await v2Page.waitForTimeout(600);
  const clsToV2 = await readCls(v2Page);
  const m2back_390 = await measureActions(v2Page);
  const shift390 = {
    cancelDeltaX: m2_390.cancel.center.x - m1_390.cancel.center.x,
    submitDeltaX: m2_390["submit-confirm"].center.x - m1_390["submit-confirm"].center.x,
    cancelRectV1: m1_390.cancel.rect, cancelRectV2: m2_390.cancel.rect,
    submitRectV1: m1_390["submit-confirm"].rect, submitRectV2: m2_390["submit-confirm"].rect,
    clsSwitchToV1: clsToV1, clsSwitchToV2: clsToV2,
  };
  check("布局换位产生可测量的点击目标位移（两按钮中心 X 互换）",
    Math.abs(shift390.cancelDeltaX) > 20 && Math.abs(shift390.submitDeltaX) > 20 &&
    shift390.cancelDeltaX * shift390.submitDeltaX < 0, shift390);
  check("样式切换期间 CLS 被记录且为正（布局偏移可观测）",
    (clsToV1.cls > 0 || clsToV2.cls > 0), { clsToV1, clsToV2 });

  // ---------------- 用鼠标点击“新布局提交确认的视觉中心”，验证命中的是提交动作并触发版本门
  const submitCenter = m2back_390["submit-confirm"].center;
  const submitRespPromise = v2Page.waitForResponse(
    (r) => r.url().includes(`/drafts/${draftId}/submit`), { timeout: 10000 }).catch(() => null);
  await v2Page.mouse.click(submitCenter.x, submitCenter.y);
  const submitResp = await submitRespPromise;
  const submitJson = submitResp ? await submitResp.json().catch(() => null) : null;
  check("390 坐标点击新布局“提交确认”中心：请求确实到达 submit 且被版本门以 layout 不一致拒绝（未受理）",
    submitResp && submitResp.status() === 403 && submitJson?.code === "LAYOUT_VERSION_NOT_AUTHORIZED",
    { center: submitCenter, status: submitResp?.status(), code: submitJson?.code, message: submitJson?.message });
  const regsAfterProbe = await api(`/registrations?draftId=${draftId}`);
  check("探测性错版点击未产生任何受理记录", regsAfterProbe.items.length === 0, { count: regsAfterProbe.items.length });
  await report.shot(v2Page, "11-geo-v2-coordinate-submit-gate-390", section);

  // 旧窗真实点击“取消”→ 弹窗命中正确目标
  await jiaPage.click("[data-action='cancel']");
  const dialogOpen = await jiaPage.$eval("#cancel-dialog", (d) => d.open).catch(() => false);
  check("390 旧窗点击取消按钮：打开取消确认弹窗（点击目标核对正确）", dialogOpen === true);
  await report.shot(jiaPage, "12-cancel-dialog-hit-390", section);
  await jiaPage.click('[data-action="cancel-resume"]');
  await ctx.close();

  // ---------------- 1280×800 同样核对
  const ctxD = await newViewportContext(browser, 1280, 800);
  const dPage = await ctxD.newPage();
  const dCol = attachRequestCollector(dPage);
  await dPage.goto(`${BASE}/contracts/?draft=${draftId}&actor=jia`, { waitUntil: "domcontentloaded" });
  await dPage.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  await waitStyleDataset(dPage, "2.0.0");
  const m2_1280 = await measureActions(dPage);
  check("1280 新布局：顺序 [提交确认, 取消] 且中心点命中正确",
    JSON.stringify(m2_1280.visualOrder) === JSON.stringify(["submit-confirm", "cancel"]) &&
    m2_1280.cancel.hitMatches && m2_1280["submit-confirm"].hitMatches, m2_1280);
  check("1280 新布局 CSS 请求仅 contract/2.0.0",
    dCol.cssUrls().length === 1 && dCol.cssUrls()[0].includes("/contract/2.0.0/"), dCol.cssUrls());
  await report.shot(dPage, "13-geo-v2-swapped-1280", section);

  // 回滚渠道到 1.0.0 后重载（无 pin，取活跃指针）
  const rb = await api("/channels/contract/rollback", { method: "POST", body: { version: "1.0.0" } });
  check("合同渠道回滚到 1.0.0（layout-1）", rb.active.version === "1.0.0" && rb.active.layoutVersion === "contract-layout-1",
    { previous: rb.previous?.version });
  await dPage.reload({ waitUntil: "domcontentloaded" });
  await dPage.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  await waitStyleDataset(dPage, "1.0.0");
  const m1_1280 = await measureActions(dPage);
  check("1280 回滚后：顺序恢复 [取消, 提交确认] 且命中正确",
    JSON.stringify(m1_1280.visualOrder) === JSON.stringify(["cancel", "submit-confirm"]) &&
    m1_1280.cancel.hitMatches && m1_1280["submit-confirm"].hitMatches, m1_1280);
  const valuesAfterRollback = await dPage.evaluate((keys) => Object.fromEntries(keys.map((k) => [k, document.getElementById(`f-${k}`).value])), FOCUS_ORDER);
  check("1280 回滚重载后在办字段仍完整",
    FOCUS_ORDER.every((k) => valuesAfterRollback[k] === FIELDS[k]), { valuesAfterRollback });
  await report.shot(dPage, "14-geo-v1-after-rollback-1280", section);
  await ctxD.close();

  // ---------------- 公共字号令牌 latest-only：只剩一个可服务版本
  await api("/trains/common-font/activate", { method: "POST", body: { version: "1.1.0" } });
  const oldToken = await apiRaw("/api/delivery/tokens/common-font/1.0.0/tokens.css");
  const newToken = await apiRaw("/api/delivery/tokens/common-font/1.1.0/tokens.css");
  check("公共字号令牌切换后旧版 1.0.0 返回 410（只剩 1.1.0 可服务），新版 200",
    oldToken.status === 410 && newToken.status === 200, { old: oldToken.status, new: newToken.status });

  report.evidence.put("scenario2_geometry", {
    viewport390: { v1: m1_390, v2: m2_390, shift: shift390 },
    viewport1280: { v2: m2_1280, v1AfterRollback: m1_1280 },
    focusTrail: saved.draft.focusTrail,
    token: { oldStatus: oldToken.status, newStatus: newToken.status },
  });
}
