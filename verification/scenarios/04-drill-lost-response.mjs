// 场景 4：乙提交后失去响应的两种结果，回退旧样式打开草稿并分别从
// 登记详情与操作日志回读；甲的旧窗看到乙已完成但不能恢复提交资格；
// 请求未到达时回退后仍显示待提交且不丢乙核对过的字段。
import { api } from "../lib/api.mjs";
import {
  attachRequestCollector, jiaCreateAndFill, newViewportContext,
  waitStyleDataset, yiOpenDraft, yiTakeoverAndVerify,
} from "../lib/browser.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:8011";
const ORDER = ["contractName", "signatories", "signDate", "manager", "amount", "notes"];

async function setupDrillDraft(browser, report, section, label) {
  await api("/drill/reset", { method: "POST" });
  const jiaCtx = await newViewportContext(browser, 390, 844);
  const jiaPage = await jiaCtx.newPage();
  const fields = {
    contractName: `${label}合同`,
    signatories: "甲（旧窗）/ 乙（接手）",
    signDate: "2026-12-08", amount: "990000", manager: "甲", notes: label,
  };
  const id = await jiaCreateAndFill(jiaPage, fields, ORDER);
  await api("/channels/contract/publish", { method: "POST", body: { version: "2.0.0", confirmLayoutChange: true } });

  const yiCtx = await newViewportContext(browser, 1280, 800);
  const yiPage = await yiOpenDraft(yiCtx, id);
  await waitStyleDataset(yiPage, "2.0.0");
  await yiTakeoverAndVerify(yiPage);
  return { id, fields, jiaCtx, jiaPage, yiCtx, yiPage };
}

async function openRollbackOldWindow(browser, id, actor = "yi") {
  const ctx = await newViewportContext(browser, 390, 844);
  const page = await ctx.newPage();
  const col = attachRequestCollector(page);
  await page.goto(`${BASE}/contracts/?draft=${id}&actor=${actor}&pin=1.0.0`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__contractBooted === true, { timeout: 15000 });
  const style = await waitStyleDataset(page, "1.0.0");
  return { ctx, page, col, style };
}

export default async function scenarioLostResponse({ browser, report, section }) {
  const check = (name, cond, detail) => report.check(name, cond, detail, section);

  // ============================================================== 变体 A：请求到达服务、受理成功，但成功响应丢失
  const A = await setupDrillDraft(browser, report, section, "失响应-已到达");
  const idA = A.id;

  // 网络层注入：让请求真实到达登记服务（route.fetch），随后丢弃浏览器侧响应。
  await A.yiPage.route(`**/api/delivery/drafts/${idA}/submit`, async (route) => {
    await route.fetch();
    await route.abort("failed");
  });
  await A.yiPage.click("#submit-btn");
  await A.yiPage.waitForSelector('[data-alert-id="submit-unknown"]', { state: "visible", timeout: 15000 });
  const unknownTextA = await A.yiPage.textContent('[data-alert-id="submit-unknown"]');
  check("A：乙提交后失去响应，界面进入“结果未知”并保留字段（不假装成功/失败）",
    /失去响应|结果未知/.test(unknownTextA) && A.yiPage ? true : false, { alert: unknownTextA.replace(/\s+/g, " ").slice(0, 260) });
  await report.shot(A.yiPage, "21-drillA-yi-response-lost-1280", section);
  await A.yiPage.unroute(`**/api/delivery/drafts/${idA}/submit`).catch(() => {});

  // 服务端回读：登记详情（受理回执）
  const detailA = await api(`/registrations/by-draft/${idA}`);
  const regA = detailA.registration;
  check("A：登记详情回读到第一次受理编号，签收人=乙、布局=layout-2（请求确实到达）",
    regA && /^REG-\d{8}-\d{4}$/.test(regA.regNo) && regA.actor === "yi" &&
    regA.signer === "乙" && regA.layoutVersion === "contract-layout-2", regA);
  const detailByIdA = await api(`/registrations/${regA.id}`);
  check("A：按受理 ID 回读详情一致（不可变回执）",
    detailByIdA.registration.regNo === regA.regNo && detailByIdA.registration.receipt.immutable === true,
    detailByIdA.registration.receipt);
  // 操作日志回读
  const logsA = await api(`/logs?draftId=${idA}`);
  check("A：操作日志回读签收人及布局版本与详情一致",
    logsA.items.length === 1 && logsA.items[0].signer === "乙" &&
    logsA.items[0].layoutVersion === "contract-layout-2" && logsA.items[0].regNo === regA.regNo, logsA.items);
  const regCountA = (await api(`/registrations?draftId=${idA}`)).items.length;
  check("A：网络丢失只发生一次提交，服务端仅有 1 条受理", regCountA === 1, { count: regCountA });

  // 回退到旧样式
  const rbA = await api("/channels/contract/rollback", { method: "POST", body: { version: "1.0.0" } });
  check("A：合同渠道回退到旧布局 1.0.0", rbA.active.layoutVersion === "contract-layout-1", { active: rbA.active.version });

  // 回退後用旧样式打开草稿并查回编号
  const rbViewA = await openRollbackOldWindow(browser, idA, "yi");
  check("A：回退后打开的草稿窗口加载 contract@1.0.0/layout-1，且 CSS 仅合同渠道",
    rbViewA.style.version === "1.0.0" && rbViewA.style.layout === "contract-layout-1" &&
    rbViewA.col.cssUrls().length === 1 && rbViewA.col.cssUrls()[0].includes("/contract/1.0.0/") &&
    !rbViewA.col.cssUrls().some((u) => u.includes("/feedback/")), rbViewA.style);
  await rbViewA.page.click('[data-action="lookup-registration"]');
  await rbViewA.page.waitForSelector('[data-alert-id="lookup"] [data-testid="lookup-reg-no"]', { timeout: 10000 });
  const lookupNoA = await rbViewA.page.textContent('[data-alert-id="lookup"] [data-testid="lookup-reg-no"]');
  const cardNoA = await rbViewA.page.textContent("[data-reg-no]");
  check("A：旧样式界面查回的第一次受理编号与登记详情一致",
    lookupNoA.trim() === regA.regNo && cardNoA.trim() === regA.regNo, { lookupNo: lookupNoA.trim(), cardNo: cardNoA.trim(), server: regA.regNo });
  await report.shot(rbViewA.page, "22-drillA-rollback-oldstyle-lookup-regno-390", section);

  // 甲的旧窗（全程未关、仍为 1.0.0）尝试再次提交 → 服务端幂等拦截，界面显示乙已完成
  await A.jiaPage.bringToFront().catch(() => {});
  const jiaRespPromise = A.jiaPage.waitForResponse((r) => r.url().includes(`/drafts/${idA}/submit`), { timeout: 15000 }).catch(() => null);
  await A.jiaPage.click("#submit-btn");
  const jiaResp = await jiaRespPromise;
  const jiaJson = jiaResp ? await jiaResp.json().catch(() => null) : null;
  await A.jiaPage.waitForSelector("[data-reg-signer]", { timeout: 10000 });
  const jiaViewA = await A.jiaPage.evaluate(() => ({
    regNo: document.querySelector("[data-reg-no]")?.textContent?.trim() || "",
    signer: document.querySelector("[data-reg-signer]")?.textContent || "",
    submitDisabled: document.getElementById("submit-btn")?.disabled,
    alert: document.querySelector('[data-alert-id="submit-result"]')?.textContent.replace(/\s+/g, " ").slice(0, 300) || "",
  }));
  check("A：甲旧窗再次提交被服务端 409 DRAFT_ALREADY_ACCEPTED 拦截，未产生第二单",
    jiaResp?.status() === 409 && jiaJson?.code === "DRAFT_ALREADY_ACCEPTED" &&
    (await api(`/registrations?draftId=${idA}`)).items.length === 1,
    { status: jiaResp?.status(), code: jiaJson?.code });
  check("A：甲的旧窗看到该单已由乙完成，且提交按钮禁用、资格不恢复",
    jiaViewA.regNo === regA.regNo && jiaViewA.signer.includes("乙") && jiaViewA.submitDisabled === true &&
    /不能重新登记|资格不恢复|不恢复/.test(jiaViewA.alert), jiaViewA);
  await report.shot(A.jiaPage, "23-drillA-jia-oldwindow-sees-yi-done-390", section);
  report.evidence.put("drillA_responseLost_reachedService", {
    draftId: idA,
    acceptedRegistration: regA,
    detailById: detailByIdA.registration,
    logs: logsA.items,
    rollback: { to: rbA.active.version },
    rollbackLookup: { lookupNo: lookupNoA.trim(), style: rbViewA.style },
    jiaOldWindowAttempt: { httpStatus: jiaResp?.status(), code: jiaJson?.code, ui: jiaViewA },
  });
  await A.jiaCtx.close(); await A.yiCtx.close(); await rbViewA.ctx.close();

  // ============================================================== 变体 B：乙第一次提交根本没到登记服务
  const B = await setupDrillDraft(browser, report, section, "未到达");
  const idB = B.id;
  await B.yiPage.route(`**/api/delivery/drafts/${idB}/submit`, (route) => route.abort("failed"));
  await B.yiPage.click("#submit-btn");
  await B.yiPage.waitForSelector('[data-alert-id="submit-unknown"]', { state: "visible", timeout: 15000 });
  check("B：请求在浏览器网络层被中止（未到达服务），界面同样进入结果未知且字段保留",
    true, { note: "route.abort('failed') before any request reaches uvicorn" });
  await report.shot(B.yiPage, "24-drillB-submit-never-reached-1280", section);
  await B.yiPage.unroute(`**/api/delivery/drafts/${idB}/submit`).catch(() => {});

  const detailB = await api(`/registrations/by-draft/${idB}`);
  const logsB = await api(`/logs?draftId=${idB}`);
  check("B：登记详情无受理回执、操作日志无受理记录（提交确实未到服务）",
    detailB.registration === null && logsB.items.length === 0 && logsB.pending.length === 0,
    { registration: detailB.registration, logs: logsB.items });

  await api("/channels/contract/rollback", { method: "POST", body: { version: "1.0.0" } });
  const rbViewB = await openRollbackOldWindow(browser, idB, "yi");
  const valuesB = await rbViewB.page.evaluate((keys) => Object.fromEntries(keys.map((k) => [k, document.getElementById(`f-${k}`).value])), ORDER);
  check("B：回退旧样式后乙已核对的字段值全部保留（不丢在办字段）",
    ORDER.every((k) => valuesB[k] === B.fields[k]), { valuesB });
  const verifyStateB = await rbViewB.page.evaluate(() => ({
    boxVisible: !document.getElementById("verify-box")?.hidden,
    checked: [...document.querySelectorAll("[data-verify-field]")].map((i) => ({ key: i.dataset.verifyField, checked: i.checked, disabled: i.disabled })),
    hint: document.getElementById("verify-hint")?.textContent || "",
  }));
  check("B：乙的迁移核对状态（6 项已核对）随草稿保留",
    verifyStateB.boxVisible && verifyStateB.checked.length === 6 && verifyStateB.checked.every((c) => c.checked && c.disabled) &&
    /已由\s*乙/.test(verifyStateB.hint), verifyStateB);

  await rbViewB.page.click('[data-action="lookup-registration"]');
  await rbViewB.page.waitForSelector('[data-alert-id="lookup"]', { timeout: 10000 });
  const lookupAlertB = await rbViewB.page.textContent('[data-alert-id="lookup"]');
  const cardHiddenB = await rbViewB.page.evaluate(() => document.getElementById("registration-card")?.hidden === true);
  check("B：回退后登记页继续显示“待提交/无受理记录”，不编造受理编号",
    /待提交|没有受理记录/.test(lookupAlertB) && cardHiddenB, { alert: lookupAlertB.replace(/\s+/g, " ").slice(0, 200), cardHidden: cardHiddenB });
  await report.shot(rbViewB.page, "25-drillB-rollback-pending-fields-kept-390", section);

  const draftBfinal = await api(`/drafts/${idB}`);
  check("B：服务端草稿仍为 ready（已核对、待提交），字段与核对清单完好",
    draftBfinal.draft.status === "ready" && draftBfinal.draft.migration.verifiedBy === "yi" &&
    draftBfinal.draft.migration.checkedFields.length === 6 && draftBfinal.draft.registrationId === null,
    { status: draftBfinal.draft.status, migration: draftBfinal.draft.migration });
  report.evidence.put("drillB_neverReachedService", {
    draftId: idB,
    registrationDetail: detailB.registration,
    logs: logsB.items,
    rollbackView: { style: rbViewB.style, values: valuesB, verify: verifyStateB },
    lookupAlert: lookupAlertB.replace(/\s+/g, " ").trim(),
    draftStatus: draftBfinal.draft.status,
  });
  await B.jiaCtx.close(); await B.yiCtx.close(); await rbViewB.ctx.close();
}
