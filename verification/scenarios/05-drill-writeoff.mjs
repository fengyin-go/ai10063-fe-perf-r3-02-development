// 场景 5：回退确认页核销的两条路径，以及延迟日志到达前后的结案拦截与提交人不可变。
// C1：乙受理已入登记详情、响应丢失、日志延迟；发布席凭回执先核销，日志到达后仅核对。
// C2：回退确认保留待核；日志未出现时在核销台与甲旧窗分别尝试结案/重新登记均被阻止；
//     日志到达后凭日志核对核销；后到日志不改变已确认提交人。
import { api, apiRaw } from "../lib/api.mjs";
import {
  jiaCreateAndFill, newViewportContext, waitStyleDataset,
  yiOpenDraft, yiTakeoverAndVerify,
} from "../lib/browser.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:8011";
const ORDER = ["contractName", "signatories", "signDate", "manager", "amount", "notes"];

async function setupDelayedDraft(browser, label) {
  await api("/drill/reset", { method: "POST" });
  await api("/drill/faults", { method: "POST", body: { delayLog: true } });
  const jiaCtx = await newViewportContext(browser, 390, 844);
  const jiaPage = await jiaCtx.newPage();
  const fields = {
    contractName: `${label}合同`,
    signatories: "甲（旧窗）/ 乙（接手）",
    signDate: "2026-12-08", amount: "1200000", manager: "甲", notes: label,
  };
  const id = await jiaCreateAndFill(jiaPage, fields, ORDER);
  await api("/channels/contract/publish", { method: "POST", body: { version: "2.0.0", confirmLayoutChange: true } });
  const yiCtx = await newViewportContext(browser, 1280, 800);
  const yiPage = await yiOpenDraft(yiCtx, id);
  await waitStyleDataset(yiPage, "2.0.0");
  await yiTakeoverAndVerify(yiPage);
  await yiPage.route(`**/api/delivery/drafts/${id}/submit`, async (route) => {
    await route.fetch(); // 请求到达登记服务并完成受理
    await route.abort("failed"); // 成功响应丢失
  });
  await yiPage.click("#submit-btn");
  await yiPage.waitForSelector('[data-alert-id="submit-unknown"]', { state: "visible", timeout: 15000 });
  await yiPage.unroute(`**/api/delivery/drafts/${id}/submit`).catch(() => {});
  const detail = await api(`/registrations/by-draft/${id}`);
  const logs = await api(`/logs?draftId=${id}`);
  const drill = await api("/drill/state");
  await api("/channels/contract/rollback", { method: "POST", body: { version: "1.0.0" } });
  return { id, fields, jiaCtx, jiaPage, yiCtx, yiPage, reg: detail.registration, visibleLogs: logs.items, pendingLogs: logs.pending, drill };
}

async function openRelease(browser, id) {
  const ctx = await newViewportContext(browser, 1280, 800);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/release/?draft=${id}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#wo-reg-no", { timeout: 15000 });
  await page.waitForFunction(() => /延迟中\s*1\s*条/.test(document.getElementById("pending-log-count")?.textContent || ""), { timeout: 10000 });
  return { ctx, page };
}

export default async function scenarioWriteoff({ browser, report, section }) {
  const check = (name, cond, detail) => report.check(name, cond, detail, section);

  // ============================================================== C1：凭回执先核销，日志后到仅核对
  const C1 = await setupDelayedDraft(browser, "核销C1-回执优先");
  check("C1：乙的确认已入登记详情（回执可读），操作日志延迟（可见 0 / 待投递 1）",
    C1.reg && /^REG-/.test(C1.reg.regNo) && C1.reg.actor === "yi" && C1.reg.layoutVersion === "contract-layout-2" &&
    C1.visibleLogs.length === 0 && C1.pendingLogs.length === 1 && C1.drill.pendingLogCount === 1,
    { regNo: C1.reg?.regNo, pending: C1.pendingLogs.map((l) => l.id) });

  const rel1 = await openRelease(browser, C1.id);
  const regNoC1 = await rel1.page.textContent("#wo-reg-no");
  check("C1：回退确认页展示登记详情回执编号与延迟日志计数",
    regNoC1.trim() === C1.reg.regNo, { uiRegNo: regNoC1.trim(), server: C1.reg.regNo });
  await report.shot(rel1.page, "26-c1-rollback-page-receipt-before-log-1280", section);

  await rel1.page.click("#btn-wo-receipt");
  await rel1.page.waitForSelector("#wo-alert .alert-ok", { timeout: 10000 });
  const woC1 = (await api("/writeoffs")).items.find((w) => w.draftId === C1.id);
  check("C1：发布席凭登记回执核销成功（W-0001 / confirmed / basis=receipt）",
    woC1 && woC1.status === "confirmed" && woC1.basis === "receipt" && woC1.regNo === C1.reg.regNo && woC1.acceptor === "乙", woC1);

  // 日志延迟到回退之后才出现
  const releasedC1 = await api("/drill/release-logs", { method: "POST" });
  check("C1：释放延迟日志 1 条", releasedC1.released.length === 1 && releasedC1.released[0].signer === "乙",
    releasedC1.released);
  await rel1.page.click('[data-action="wo-refresh"]');
  await rel1.page.waitForSelector("#receipt-log-crosscheck", { timeout: 10000 });
  const crossC1 = await rel1.page.textContent("#receipt-log-crosscheck");
  const logRowC1 = await rel1.page.textContent(`[data-log-id="${releasedC1.released[0].id}"]`);
  check("C1：日志到达后在核销页仅作核对，回执与日志签收人/布局一致",
    /一致\s*✓/.test(crossC1) && /乙/.test(logRowC1) && /contract-layout-2/.test(logRowC1),
    { cross: crossC1.replace(/\s+/g, " ").slice(0, 300), logRow: logRowC1.replace(/\s+/g, " ").slice(0, 200) });
  await report.shot(rel1.page, "27-c1-log-arrives-crosscheck-only-1280", section);
  const woC1After = (await api("/writeoffs")).items.find((w) => w.id === woC1.id);
  const regC1After = (await api(`/registrations/${C1.reg.id}`)).registration;
  check("C1：日志到达不改变回执核销依据与已确认提交人（仍为乙）",
    woC1After.basis === "receipt" && woC1After.status === "confirmed" && regC1After.actor === "yi" && regC1After.signer === "乙",
    { writeoff: woC1After, registration: { actor: regC1After.actor, signer: regC1After.signer } });
  report.evidence.put("writeoffC1_receiptFirst", {
    draftId: C1.id, regNo: C1.reg.regNo, writeoff: woC1After,
    delayedLog: releasedC1.released[0], uiCrosscheck: crossC1.replace(/\s+/g, " ").trim(),
  });
  await C1.jiaCtx.close(); await C1.yiCtx.close(); await rel1.ctx.close();

  // ============================================================== C2：保留待核 → 日志缺席时结案拦截 → 日志后核销
  const C2 = await setupDelayedDraft(browser, "核销C2-待核");
  check("C2：同样具备已入详情的受理与 1 条延迟日志",
    C2.reg && C2.reg.actor === "yi" && C2.visibleLogs.length === 0 && C2.pendingLogs.length === 1,
    { regNo: C2.reg?.regNo, pending: C2.pendingLogs.map((l) => l.id) });

  const rel2 = await openRelease(browser, C2.id);
  await rel2.page.click("#btn-wo-pending");
  await rel2.page.waitForSelector("#wo-alert .alert-warn", { timeout: 10000 });
  const woC2pending = (await api("/writeoffs")).items.find((w) => w.draftId === C2.id);
  check("C2：回退确认保留待核（pending_verification / awaiting_log）",
    woC2pending && woC2pending.status === "pending_verification" && woC2pending.basis === "awaiting_log", woC2pending);

  // 日志尚未出现：核销台尝试结案
  await rel2.page.click("#btn-wo-close");
  await rel2.page.waitForSelector("#wo-alert .alert-err", { timeout: 10000 });
  const closeAlertUi = await rel2.page.textContent("#wo-alert");
  check("C2：日志未出现时在回退确认页尝试结案被阻止（CASE_CLOSE_BLOCKED），并指回已受理编号",
    /CASE_CLOSE_BLOCKED/.test(closeAlertUi) && closeAlertUi.includes(C2.reg.regNo) && /不会重新发起登记/.test(closeAlertUi),
    { alert: closeAlertUi.replace(/\s+/g, " ").slice(0, 320) });
  await report.shot(rel2.page, "28-c2-close-blocked-on-release-page-1280", section);

  // 日志尚未出现：甲的旧窗尝试重新发起登记
  await C2.jiaPage.bringToFront().catch(() => {});
  const jiaSubmitP = C2.jiaPage.waitForResponse((r) => r.url().includes(`/drafts/${C2.id}/submit`), { timeout: 15000 }).catch(() => null);
  await C2.jiaPage.click("#submit-btn");
  const jiaResp = await jiaSubmitP;
  const jiaJson = jiaResp ? await jiaResp.json().catch(() => null) : null;
  await C2.jiaPage.waitForSelector("[data-reg-signer]", { timeout: 10000 });
  const jiaViewC2 = await C2.jiaPage.evaluate(() => ({
    regNo: document.querySelector("[data-reg-no]")?.textContent?.trim() || "",
    signer: document.querySelector("[data-reg-signer]")?.textContent || "",
    disabled: document.getElementById("submit-btn")?.disabled,
  }));
  const regsC2BeforeLog = (await api(`/registrations?draftId=${C2.id}`)).items;
  const logsC2BeforeLog = await api(`/logs?draftId=${C2.id}`);
  check("C2：甲旧窗在日志缺席时重新提交被 409 拦截，服务端仍只有 1 条受理、可见日志仍为 0",
    jiaResp?.status() === 409 && jiaJson?.code === "DRAFT_ALREADY_ACCEPTED" &&
    regsC2BeforeLog.length === 1 && logsC2BeforeLog.items.length === 0 && logsC2BeforeLog.pending.length === 1,
    { httpStatus: jiaResp?.status(), code: jiaJson?.code, registrations: regsC2BeforeLog.map((r) => r.regNo), visibleLogs: logsC2BeforeLog.items.length });
  check("C2：甲旧窗界面显示乙已完成且提交按钮禁用",
    jiaViewC2.regNo === C2.reg.regNo && jiaViewC2.signer.includes("乙") && jiaViewC2.disabled === true, jiaViewC2);
  await report.shot(C2.jiaPage, "29-c2-jia-oldwindow-reinitiate-blocked-390", section);

  // 后到日志出现
  const releasedC2 = await api("/drill/release-logs", { method: "POST" });
  check("C2：延迟日志在后于回退/结案尝试之后投递", releasedC2.released.length === 1 && releasedC2.released[0].id === C2.pendingLogs[0].id,
    releasedC2.released);
  await rel2.page.click('[data-action="wo-refresh"]');
  const c2LogId = releasedC2.released[0].id;
  await rel2.page.waitForFunction(
    (logId) => document.querySelector(`[data-log-id="${logId}"]`) &&
      !document.getElementById("btn-wo-confirm-log")?.disabled,
    c2LogId,
    { timeout: 10000 },
  );
  const logRowC2 = await rel2.page.textContent(`[data-log-id="${c2LogId}"]`);
  check("C2：日志回读实际受理人=乙、布局=layout-2，与登记详情一致",
    /乙/.test(logRowC2) && /contract-layout-2/.test(logRowC2) && releasedC2.released[0].regNo === C2.reg.regNo,
    { log: releasedC2.released[0], row: logRowC2.replace(/\s+/g, " ").slice(0, 200) });
  await report.shot(rel2.page, "30-c2-log-arrived-confirm-writeoff-ready-1280", section);

  // 凭日志核销待核单
  await rel2.page.click("#btn-wo-confirm-log");
  await rel2.page.waitForSelector("#wo-alert .alert-ok", { timeout: 10000 });
  const confirmAlert = await rel2.page.textContent("#wo-alert");
  const woC2done = (await api("/writeoffs")).items.find((w) => w.id === woC2pending.id);
  check("C2：凭后到日志核对受理人后核销成功，crossCheck.matched=true",
    woC2done.status === "confirmed" && woC2done.basis === "log" && woC2done.logCrossCheck?.matched === true &&
    woC2done.logCrossCheck.regSigner === "乙" && woC2done.logCrossCheck.logSigner === "乙" &&
    /一致/.test(confirmAlert), { writeoff: woC2done, alert: confirmAlert.replace(/\s+/g, " ").slice(0, 300) });
  await report.shot(rel2.page, "31-c2-writeoff-confirmed-by-log-1280", section);

  // 不可变性：后到日志不得改变已确认提交人；不存在日志/受理的写改接口
  const regC2final = (await api(`/registrations/${C2.reg.id}`)).registration;
  const logsC2final = await api(`/logs?draftId=${C2.id}`);
  const postLog = await apiRaw("/api/delivery/logs", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  check("C2：登记详情提交人始终为乙（后到日志不改变已确认提交人），日志仅追加 1 条",
    regC2final.actor === "yi" && regC2final.signer === "乙" && regC2final.regNo === C2.reg.regNo &&
    logsC2final.items.length === 1 && logsC2final.items[0].actor === "yi",
    { registration: { regNo: regC2final.regNo, actor: regC2final.actor, signer: regC2final.signer }, logs: logsC2final.items });
  check("C2：服务未提供日志写入/篡改端点（POST /logs 为 404/405）",
    postLog.status === 404 || postLog.status === 405, { status: postLog.status });
  report.evidence.put("writeoffC2_pendingThenLog", {
    draftId: C2.id, regNo: C2.reg.regNo,
    pendingWriteoff: woC2pending, closeAttemptUi: closeAlertUi.replace(/\s+/g, " ").trim(),
    jiaOldWindowAttempt: { httpStatus: jiaResp?.status(), code: jiaJson?.code, ui: jiaViewC2 },
    delayedLog: releasedC2.released[0],
    confirmedWriteoff: woC2done,
    finalRegistration: { regNo: regC2final.regNo, actor: regC2final.actor, signer: regC2final.signer },
  });
  await C2.jiaCtx.close(); await C2.yiCtx.close(); await rel2.ctx.close();
}
