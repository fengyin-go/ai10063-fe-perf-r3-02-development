// 场景 3：两种签权策略分支。
// A. 保留甲的原布局一次确认许可：乙只能发起交接，乙提交被服务端拒绝；甲旧窗按 layout-1 受理。
// B. 甲窗升级、乙按新版接手：旧许可作废，乙未核对前提交被拒；核对迁入字段后乙获 layout-2 许可并受理；
//    甲的旧窗刷新后能看到该单已由乙完成且提交资格不恢复。
import { api } from "../lib/api.mjs";
import {
  clickSubmitAndWaitResponse, jiaCreateAndFill, newViewportContext,
  waitStyleDataset, yiOpenDraft,
} from "../lib/browser.mjs";

const FIELDS_A = {
  contractName: "签权分支A · 甲保留原签权合同",
  signatories: "甲登记员 / 合作方A",
  signDate: "2026-12-08", amount: "320000", manager: "甲", notes: "分支A",
};
const FIELDS_B = {
  contractName: "签权分支B · 乙升级接手合同",
  signatories: "甲登记员 / 乙接手登记员",
  signDate: "2026-12-08", amount: "640000", manager: "甲→乙", notes: "分支B",
};
const ORDER = ["contractName", "signatories", "signDate", "manager", "amount", "notes"];

export default async function scenarioAuthorityBranches({ browser, report, section }) {
  const check = (name, cond, detail) => report.check(name, cond, detail, section);

  // ============================================================== 分支 A：保留甲的原签权
  await api("/drill/reset", { method: "POST" });
  const ctxJia = await newViewportContext(browser, 390, 844);
  const jiaPage = await ctxJia.newPage();
  const idA = await jiaCreateAndFill(jiaPage, FIELDS_A, ORDER);
  check("分支A：甲在 390 旧窗创建草稿并保存字段/焦点", !!idA, { draftId: idA });

  await api("/channels/contract/publish", { method: "POST", body: { version: "2.0.0", confirmLayoutChange: true } });

  const ctxYi = await newViewportContext(browser, 1280, 800);
  const yiPage = await yiOpenDraft(ctxYi, idA);
  const yiStyle = await waitStyleDataset(yiPage, "2.0.0");
  const bannerYi = await yiPage.textContent("#authority-banner");
  check("分支A：乙的 1280 新窗加载 layout-2，横幅明确指出仍可提交的是甲（layout-1）",
    yiStyle.layout === "contract-layout-2" && bannerYi.includes("甲") && bannerYi.includes("contract-layout-1"),
    { style: yiStyle, banner: bannerYi.replace(/\s+/g, " ").slice(0, 300) });
  await report.shot(yiPage, "15-branchA-yi-banner-authority-1280", section);

  await yiPage.click("#request-handover-btn");
  await yiPage.waitForFunction(
    () => /原签权保留/.test(document.querySelector('[data-alert-id="workflow"]')?.textContent || ""),
    { timeout: 10000 },
  );
  const draftAafterHandover = await api(`/drafts/${idA}`);
  const handover = draftAafterHandover.draft.handovers.at(-1);
  check("分支A：乙发起交接后，权威仍是甲的 G-0001/layout-1 有效许可，交接仅为 request",
    draftAafterHandover.draft.authority.actor === "jia" &&
    draftAafterHandover.draft.authority.layoutVersion === "contract-layout-1" &&
    draftAafterHandover.draft.authority.grantId === "G-0001" &&
    draftAafterHandover.draft.grants[0].state === "valid" &&
    handover.mode === "request" && handover.status === "requested",
    { authority: draftAafterHandover.draft.authority, handover });

  const yiSubmit = await clickSubmitAndWaitResponse(yiPage);
  check("分支A：乙在新窗点击提交，服务端 403 拒绝（NO_CONFIRM_GRANT），乙不能代签",
    yiSubmit?.status === 403 && yiSubmit.json?.code === "NO_CONFIRM_GRANT",
    { status: yiSubmit?.status, code: yiSubmit?.json?.code, message: yiSubmit?.json?.message });
  const regsA = await api(`/registrations?draftId=${idA}`);
  check("分支A：乙被拒后草稿仍无受理记录", regsA.items.length === 0, { count: regsA.items.length });
  await report.shot(yiPage, "16-branchA-yi-submit-rejected-1280", section);

  // 甲的旧窗（仍加载 1.0.0/layout-1）提交 → 受理为甲
  const jiaSubmit = await clickSubmitAndWaitResponse(jiaPage);
  check("分支A：甲的旧布局窗口提交成功（200），受理签收人=甲、布局=contract-layout-1、样式=1.0.0",
    jiaSubmit?.status === 200 && jiaSubmit.json?.registration?.signer === "甲" &&
    jiaSubmit.json.registration.layoutVersion === "contract-layout-1" &&
    jiaSubmit.json.registration.styleVersion === "1.0.0",
    jiaSubmit?.json?.registration);
  const logsA = await api(`/logs?draftId=${idA}`);
  check("分支A：操作日志回读签收人=甲、布局版本=layout-1",
    logsA.items.length === 1 && logsA.items[0].signer === "甲" && logsA.items[0].layoutVersion === "contract-layout-1",
    logsA.items);
  await report.shot(jiaPage, "17-branchA-jia-accepted-oldlayout-390", section);
  report.evidence.put("branchA_keepAuthority", {
    draftId: idA,
    yiReject: { status: yiSubmit?.status, code: yiSubmit?.json?.code },
    registration: jiaSubmit?.json?.registration,
    logs: logsA.items,
  });
  await ctxJia.close();
  await ctxYi.close();

  // ============================================================== 分支 B：升级接手
  await api("/drill/reset", { method: "POST" });
  const ctxJia2 = await newViewportContext(browser, 390, 844);
  const jiaPage2 = await ctxJia2.newPage();
  const idB = await jiaCreateAndFill(jiaPage2, FIELDS_B, ORDER);
  await api("/channels/contract/publish", { method: "POST", body: { version: "2.0.0", confirmLayoutChange: true } });

  const ctxYi2 = await newViewportContext(browser, 1280, 800);
  const yiPage2 = await yiOpenDraft(ctxYi2, idB);
  await waitStyleDataset(yiPage2, "2.0.0");

  await yiPage2.click("#takeover-btn");
  await yiPage2.waitForFunction(
    () => !document.getElementById("verify-box")?.hidden && /迁移字段核对/.test(document.getElementById("verify-box")?.textContent || ""),
    { timeout: 10000 },
  );
  const draftBafterTakeover = await api(`/drafts/${idB}`);
  const oldGrant = draftBafterTakeover.draft.grants[0];
  check("分支B：乙接手后甲的旧布局许可 G-0001 立即作废（revoked），权威清空，迁移目标 layout-2",
    oldGrant.state === "revoked" && /upgrade-takeover/.test(oldGrant.revokeReason || "") &&
    draftBafterTakeover.draft.authority === null &&
    draftBafterTakeover.draft.migration.toLayout === "contract-layout-2" &&
    draftBafterTakeover.draft.migration.verifiedBy === null,
    { oldGrant, migration: draftBafterTakeover.draft.migration });
  await report.shot(yiPage2, "18-branchB-takeover-migration-pending-1280", section);

  // 未核对字段就提交 → 拒绝
  const earlySubmit = await clickSubmitAndWaitResponse(yiPage2);
  check("分支B：乙未核对迁入字段即提交，服务端 403（NO_CONFIRM_GRANT/待核对），旧签不得写入",
    earlySubmit?.status === 403 && ["NO_CONFIRM_GRANT", "MIGRATION_FIELDS_NOT_CHECKED", "GRANT_REVOKED"].includes(earlySubmit.json?.code),
    { status: earlySubmit?.status, code: earlySubmit?.json?.code });
  const regsB0 = await api(`/registrations?draftId=${idB}`);
  check("分支B：核对前无受理记录", regsB0.items.length === 0, {});

  // 逐项核对全部字段 → 领取乙的新许可
  const verifyBoxes = yiPage2.locator("[data-verify-field]");
  const verifyCount = await verifyBoxes.count();
  for (let i = 0; i < verifyCount; i += 1) {
    const box = verifyBoxes.nth(i);
    if (!(await box.isChecked())) await box.check();
  }
  await yiPage2.click("#verify-btn");
  await yiPage2.waitForFunction(() => !!document.querySelector(".authority-banner.ok"), { timeout: 10000 });
  const draftBverified = await api(`/drafts/${idB}`);
  check("分支B：乙核对全部迁入字段后获 G-0002，绑定 layout-2，权威切换为乙",
    draftBverified.draft.authority.actor === "yi" &&
    draftBverified.draft.authority.grantId === "G-0002" &&
    draftBverified.draft.authority.layoutVersion === "contract-layout-2" &&
    draftBverified.draft.migration.verifiedBy === "yi" &&
    draftBverified.draft.migration.checkedFields.length === 6,
    { authority: draftBverified.draft.authority, migration: draftBverified.draft.migration });
  await report.shot(yiPage2, "19-branchB-verified-yi-grant-1280", section);

  const yiSubmitB = await clickSubmitAndWaitResponse(yiPage2);
  check("分支B：乙按新布局提交受理成功，签收人=乙、layout-2、样式=2.0.0",
    yiSubmitB?.status === 200 && yiSubmitB.json?.registration?.signer === "乙" &&
    yiSubmitB.json.registration.layoutVersion === "contract-layout-2" &&
    yiSubmitB.json.registration.styleVersion === "2.0.0",
    yiSubmitB?.json?.registration);
  const logsB = await api(`/logs?draftId=${idB}`);
  check("分支B：操作日志回读签收人=乙、布局=layout-2",
    logsB.items[0]?.signer === "乙" && logsB.items[0]?.layoutVersion === "contract-layout-2", logsB.items);

  // 甲的旧窗刷新状态 → 看到乙已完成；提交按钮禁用，资格不恢复
  await jiaPage2.bringToFront().catch(() => {});
  await jiaPage2.click('[data-action="refresh-draft"]');
  await jiaPage2.waitForSelector("[data-reg-signer]", { timeout: 10000 });
  const jiaSees = await jiaPage2.evaluate(() => ({
    signer: document.querySelector("[data-reg-signer]")?.textContent || "",
    regNo: document.querySelector("[data-reg-no]")?.textContent || "",
    submitDisabled: document.getElementById("submit-btn")?.disabled,
    banner: document.getElementById("authority-banner")?.textContent.replace(/\s+/g, " ").slice(0, 260),
  }));
  check("分支B：甲的旧窗刷新后查到该单已由乙完成，且甲的提交按钮永久禁用（资格不恢复）",
    jiaSees.signer.includes("乙") && /REG-/.test(jiaSees.regNo) && jiaSees.submitDisabled === true &&
    jiaSees.banner.includes("乙") && jiaSees.banner.includes("不恢复"), jiaSees);
  await report.shot(jiaPage2, "20-branchB-jia-oldwindow-sees-yi-390", section);
  report.evidence.put("branchB_upgradeTakeover", {
    draftId: idB,
    oldGrantRevoked: oldGrant.id,
    earlyReject: { status: earlySubmit?.status, code: earlySubmit?.json?.code },
    registration: yiSubmitB?.json?.registration,
    logs: logsB.items,
    jiaOldWindow: jiaSees,
  });
  await ctxJia2.close();
  await ctxYi2.close();
}
