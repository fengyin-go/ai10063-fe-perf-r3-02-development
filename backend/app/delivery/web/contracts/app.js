// 合同列表 + 合同登记工作台
// 样式由 delivery.js 按 contract 渠道加载（可 ?pin=1.0.0 锁定旧窗版本）；
// 所有受理决策在后端 engine 完成，本脚本只负责状态呈现与操作编排。
import {
  api, loadChannelStyle, queryParam, parsePin,
  recordUiEvent, escapeHtml, fmtTime,
} from "/shared/delivery.js";

const FIELD_DEFS = [
  { key: "contractName", label: "合同名称", required: true },
  { key: "signatories", label: "签署方", required: true },
  { key: "signDate", label: "签署日期", required: true },
  { key: "amount", label: "合同金额（元）", required: false },
  { key: "manager", label: "负责人", required: true },
  { key: "notes", label: "附注", required: false },
];
const FIELD_KEYS = FIELD_DEFS.map((f) => f.key);
const REQUIRED_KEYS = FIELD_DEFS.filter((f) => f.required).map((f) => f.key);
const ACTOR_NAMES = { jia: "甲", yi: "乙", seat: "发布席" };

const $ = (id) => document.getElementById(id);

const state = {
  draft: null,
  manifest: null,
  actor: queryParam("actor") || "jia",
  pin: parsePin(queryParam("pin") || queryParam("style")),
  focusTrail: [],
  saveTimer: null,
  busy: false,
  bootDone: false,
};
window.__contractApp = {
  state,
  flushSave,
  reload: () => state.draft && loadDraft(state.draft.id),
  switchStyle: (version) => loadChannelStyle("contract", { version }),
};

// ------------------------------------------------------------------ alerts
function showAlert(kind, message, id = "main") {
  const box = $("alerts");
  let el = box.querySelector(`[data-alert-id="${id}"]`);
  if (!el) {
    el = document.createElement("div");
    el.className = `alert alert-${kind}`;
    el.dataset.alertId = id;
    box.appendChild(el);
  }
  el.className = `alert alert-${kind}`;
  el.innerHTML = message;
  return el;
}
function clearAlert(id) {
  const el = document.querySelector(`[data-alert-id="${id}"]`);
  if (el) el.remove();
}

// ------------------------------------------------------------------ style ribbon
function renderRibbon() {
  const m = state.manifest;
  $("style-version-badge").textContent = `contract@${m.version}`;
  const lb = $("layout-badge");
  lb.textContent = m.layoutVersion;
  lb.className = `badge ${m.layoutVersion.includes("layout-2") ? "layout-new" : "layout-old"}`;
  $("style-font").textContent = `基准字号 ${m.fontBasePx}px`;
  $("style-css").textContent = m.cssUrl;
  $("style-css").title = m.cssUrl;
  const wo = $("goto-writeoff");
  if (state.draft) wo.href = `/release/?draft=${encodeURIComponent(state.draft.id)}`;
}

// ------------------------------------------------------------------ contract list
async function loadContracts() {
  const data = await api("/contracts");
  $("contract-count").textContent = `（${data.items.length} 份）`;
  $("contract-list").innerHTML = data.items.map((c) => `
    <tr data-contract-id="${escapeHtml(c.id)}">
      <td><div class="cname">${escapeHtml(c.name)}</div><div class="muted" style="font-size:12px">${escapeHtml(c.id)}${c.regNo ? ` · ${escapeHtml(c.regNo)}` : ""}</div></td>
      <td class="col-party">${escapeHtml(c.signatories)}</td>
      <td class="col-date nowrap">${escapeHtml(c.signDate)}</td>
      <td><span class="pill ${c.status === "已登记" ? "registered" : c.status === "待确认" ? "pending" : "draft"}">${escapeHtml(c.status)}</span></td>
      <td><button type="button" class="btn btn-secondary btn-sm" data-action="open-contract" data-contract-id="${escapeHtml(c.id)}">打开登记</button></td>
    </tr>`).join("");
  renderDraftQueue();
}

async function renderDraftQueue() {
  const data = await api("/drafts");
  const q = $("draft-queue");
  if (!data.items.length) { q.innerHTML = `<p class="muted" style="font-size:13px;margin:8px 0">暂无在办草稿。</p>`; return; }
  q.innerHTML = `<p class="muted" style="font-size:12px;margin:0 0 6px">草稿队列（服务端保存）</p>` +
    data.items.map((d) => {
      const auth = d.authorityView;
      const who = d.registration ? `${d.registration.signer} 已受理 ${d.registration.regNo}`
        : auth ? `${ACTOR_NAMES[auth.actor] || auth.actor} 可提交（${auth.layoutVersion}）`
        : d.migration ? "待乙核对字段" : "无签权端";
      return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;border-top:1px solid #e8f0ee">
        <button type="button" class="btn btn-ghost btn-sm" data-action="open-draft" data-draft-id="${escapeHtml(d.id)}">${escapeHtml(d.id)}</button>
        <span style="font-size:12px;flex:1;min-width:160px">${escapeHtml(d.title || "")} · ${escapeHtml(d.status)} · ${escapeHtml(who)}</span>
      </div>`;
    }).join("");
}

// ------------------------------------------------------------------ draft rendering
function fillForm(draft) {
  for (const key of FIELD_KEYS) {
    const input = $(`f-${key}`);
    const value = draft.fields?.[key] ?? "";
    if (document.activeElement !== input && input.value !== value) input.value = value;
    document.querySelector(`[data-field-wrap="${key}"]`).classList.remove("invalid");
  }
  state.focusTrail = Array.isArray(draft.focusTrail) ? [...draft.focusTrail] : [];
  renderFocusTrail(draft);
}

function renderFocusTrail(draft) {
  const trail = state.focusTrail.length ? state.focusTrail : (draft?.focusTrail || []);
  $("focus-trail").innerHTML = trail.length
    ? `焦点序列（已保存）：${trail.map((k) => `<code>${escapeHtml(k)}</code>`).join(" → ")}` +
      (draft?.lastFocused ? `；最后焦点 <code>${escapeHtml(draft.lastFocused)}</code>` : "")
    : "焦点序列：尚未记录（在字段间移动焦点即可保存）";
}

function renderVerify(draft) {
  const box = $("verify-box");
  const mig = draft.migration;
  if (!mig) { box.hidden = true; return; }
  box.hidden = false;
  const verified = !!mig.verifiedBy;
  $("verify-hint").textContent =
    `布局由 ${mig.fromLayout}（${mig.fromVersion}）迁移到 ${mig.toLayout}（${mig.toVersion}）。` +
    (verified ? ` 已由 ${ACTOR_NAMES[mig.verifiedBy] || mig.verifiedBy} 于 ${fmtTime(mig.verifiedAt)} 逐项核对，新许可 ${mig.grantId} 已签发。`
              : " 旧布局确认许可已作废；请逐项核对迁入字段的值后领取新布局许可。");
  $("verify-list").innerHTML = FIELD_DEFS.map((f) => {
    const value = draft.fields?.[f.key] ?? "";
    const checked = verified || (mig.checkedFields || []).includes(f.key);
    return `<li>
      <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer">
        <input type="checkbox" data-verify-field="${f.key}" ${checked ? "checked" : ""} ${verified ? "disabled" : ""}>
        <span><b>${escapeHtml(f.label)}</b>${f.required ? ' <span style="color:var(--danger)">*</span>' : ""}：
          <span class="fv">${value ? escapeHtml(value) : "（空）"}</span></span>
      </label></li>`;
  }).join("");
  $("verify-btn").disabled = verified;
  $("verify-btn").textContent = verified ? "字段已核对 · 乙已获新许可" : "完成核对并领取乙的确认许可";
}

function renderRegistration(reg) {
  const card = $("registration-card");
  if (!reg) { card.hidden = true; return; }
  card.hidden = false;
  $("registration-detail").innerHTML = `
    <dt>受理编号</dt><dd data-reg-no="${escapeHtml(reg.regNo)}">${escapeHtml(reg.regNo)}</dd>
    <dt>签收人</dt><dd data-reg-signer="${escapeHtml(reg.signer)}">${escapeHtml(reg.signer)}（${escapeHtml(reg.actor)}）</dd>
    <dt>布局版本</dt><dd data-reg-layout="${escapeHtml(reg.layoutVersion)}">${escapeHtml(reg.layoutVersion)} · 样式 ${escapeHtml(reg.styleVersion || "—")}</dd>
    <dt>受理时间</dt><dd>${escapeHtml(fmtTime(reg.acceptedAt))}</dd>
    <dt>回执号</dt><dd>${escapeHtml(reg.receipt?.receiptId || "—")}（不可变回执）</dd>
    <dt>草稿</dt><dd>${escapeHtml(reg.draftId)} · 许可 ${escapeHtml(reg.grantId)}</dd>`;
}

function renderBanner(draft) {
  const banner = $("authority-banner");
  const m = state.manifest;
  const actorName = ACTOR_NAMES[state.actor] || state.actor;
  const reg = draft.registration;
  let kind = "info";
  let html = "";

  if (reg) {
    const mine = reg.actor === state.actor;
    kind = "block";
    html = `<span class="dot"></span><div>
      <b>该草稿已受理：${escapeHtml(reg.regNo)}</b>，签收人 <b>${escapeHtml(reg.signer)}</b>，按 <code>${escapeHtml(reg.layoutVersion)}</code> 提交，时间 ${escapeHtml(fmtTime(reg.acceptedAt))}。<br>
      当前窗口为 <b>${escapeHtml(actorName)}</b>（加载 ${escapeHtml(m.version)} / ${escapeHtml(m.layoutVersion)}）。
      ${mine ? "本端即受理人。" : `该单已由 <b>${escapeHtml(reg.signer)}</b> 完成；${escapeHtml(actorName)} 的原提交资格不恢复，旧窗不得重新发起登记。`}
    </div>`;
    banner.className = "authority-banner block";
    banner.innerHTML = html;
    return;
  }

  const auth = draft.authorityView;
  if (draft.migration && !draft.migration.verifiedBy) {
    kind = "warn";
    banner.className = "authority-banner warn";
    banner.innerHTML = `<span class="dot"></span><div>
      <b>布局冲突待处理：</b>草稿已从 <code>${escapeHtml(draft.migration.fromLayout)}</code> 迁移到 <code>${escapeHtml(draft.migration.toLayout)}</code>，
      甲的旧布局许可已作废。当前 <b>${escapeHtml(actorName)}</b> 窗口加载 ${escapeHtml(m.layoutVersion)}；
      <b>在乙逐项核对迁入字段并领取新许可前，任何提交都不会被受理。</b></div>`;
    return;
  }

  if (auth) {
    const authName = ACTOR_NAMES[auth.actor] || auth.actor;
    const layoutMatch = auth.layoutVersion === m.layoutVersion;
    const actorMatch = auth.actor === state.actor;
    const grantValid = auth.grantState === "valid";
    if (actorMatch && layoutMatch && grantValid) {
      kind = "ok";
      banner.className = "authority-banner ok";
      banner.innerHTML = `<span class="dot"></span><div>
        <b>本端可以继续提交：${escapeHtml(actorName)}</b> 持有 <code>${escapeHtml(auth.layoutVersion)}</code>
        的一次确认许可 <code>${escapeHtml(auth.grantId)}</code>（${escapeHtml(auth.basis || "")}）。
        当前窗口样式 ${escapeHtml(m.version)} 与获准布局一致，点击“提交确认”将由登记服务按该版本受理。</div>`;
    } else if (!actorMatch) {
      banner.className = "authority-banner warn";
      banner.innerHTML = `<span class="dot"></span><div>
        <b>当前窗口不是获准签权端。</b>本窗口为 ${escapeHtml(actorName)}（${escapeHtml(m.layoutVersion)}）；
        <b>仍可继续提交的是 ${escapeHtml(authName)}</b>（${escapeHtml(auth.layoutVersion)}，许可 <code>${escapeHtml(auth.grantId)}</code>，状态 ${escapeHtml(auth.grantState)}）。
        乙在本端只能发起交接，或走“升级接手 + 字段核对”取得新许可。</div>`;
    } else if (!layoutMatch) {
      banner.className = "authority-banner block";
      banner.innerHTML = `<span class="dot"></span><div>
        <b>窗口布局与获准版本不一致：</b>本窗口加载 <code>${escapeHtml(m.layoutVersion)}</code>，
        许可获准的是 <code>${escapeHtml(auth.layoutVersion)}</code>。请回退/锁定到获准旧样式完成原签，
        或升级后重新核对获权；服务端会按实际获准版本拒绝错版提交。</div>`;
    } else if (!grantValid) {
      banner.className = "authority-banner block";
      banner.innerHTML = `<span class="dot"></span><div>许可 <code>${escapeHtml(auth.grantId)}</code> 状态为 ${escapeHtml(auth.grantState)}，不能再用于提交。</div>`;
    }
    return;
  }

  banner.className = "authority-banner";
  banner.innerHTML = `<span class="dot"></span><div>草稿当前没有有效签权端，请通过交接或迁移核对取得确认许可。</div>`;
}

function renderWorkflow(draft) {
  const isYi = state.actor === "yi";
  const hasMigration = !!draft.migration;
  $("request-handover-btn").hidden = !(isYi && !draft.registration && !hasMigration && draft.status !== "written_off");
  $("takeover-btn").hidden = !(isYi && !draft.registration && !hasMigration);
  $("goto-writeoff").href = `/release/?draft=${encodeURIComponent(draft.id)}`;
  const submit = $("submit-btn");
  submit.disabled = !!draft.registration || draft.status === "written_off";
  submit.title = submit.disabled ? "草稿已受理/已核销，不能再次提交" : "";
}

async function loadDraft(id, { restoreFocus = false, silent = false } = {}) {
  const data = await api(`/drafts/${encodeURIComponent(id)}`);
  state.draft = data.draft;
  $("draft-id-label").textContent = `（${state.draft.id}）`;
  $("draft-context").innerHTML =
    `草稿 ${escapeHtml(state.draft.id)} · 打开人 ${escapeHtml(ACTOR_NAMES[state.draft.openedBy] || state.draft.openedBy)} · ` +
    `锁定样式 <code>${escapeHtml(state.draft.pinnedStyle.version)}</code> / ${escapeHtml(state.draft.pinnedStyle.layoutVersion)} · ` +
    `状态 <b>${escapeHtml(state.draft.status)}</b>`;
  fillForm(state.draft);
  renderVerify(state.draft);
  renderRegistration(state.draft.registration || null);
  renderBanner(state.draft);
  renderWorkflow(state.draft);
  renderDraftQueue().catch(() => {});
  renderRibbon();
  if (restoreFocus && state.draft.lastFocused) {
    const input = $(`f-${state.draft.lastFocused}`);
    if (input) input.focus({ preventScroll: true });
  }
  if (!silent) recordUiEvent("draft-loaded", { id, status: state.draft.status });
  return state.draft;
}

// ------------------------------------------------------------------ autosave + focus sequence
function collectFields() {
  const fields = {};
  for (const key of FIELD_KEYS) fields[key] = $(`f-${key}`).value;
  return fields;
}

async function flushSave() {
  if (!state.draft) return;
  try {
    const data = await api(`/drafts/${state.draft.id}/save`, {
      method: "POST",
      body: {
        fields: collectFields(),
        focusTrail: state.focusTrail,
        lastFocused: state.focusTrail.at(-1) || null,
        actor: state.actor,
        styleVersion: state.manifest?.version,
        layoutVersion: state.manifest?.layoutVersion,
      },
    });
    state.draft = data.draft;
    const now = new Date();
    $("save-state").textContent = `草稿已保存 ${now.toLocaleTimeString("zh-CN", { hour12: false })}（字段与焦点序列）`;
  } catch (err) {
    $("save-state").textContent = `保存失败：${err.message}`;
  }
}

function scheduleSave() {
  $("save-state").textContent = "正在保存…";
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(flushSave, 350);
}

// ------------------------------------------------------------------ submit
function markValidation() {
  let firstInvalid = null;
  for (const key of REQUIRED_KEYS) {
    const wrap = document.querySelector(`[data-field-wrap="${key}"]`);
    const invalid = !$( `f-${key}`).value.trim();
    wrap.classList.toggle("invalid", invalid);
    if (invalid && !firstInvalid) firstInvalid = $(`f-${key}`);
  }
  if (firstInvalid) firstInvalid.focus();
  return !firstInvalid;
}

async function onSubmit(e) {
  e.preventDefault();
  if (state.busy || !state.draft) return;
  clearAlert("submit-unknown");
  clearAlert("submit-result");
  if (!markValidation()) {
    showAlert("error", "必填字段未完成，已定位到第一个缺失字段；未发起登记。", "submit-result");
    return;
  }
  state.busy = true;
  $("submit-btn").disabled = true;
  $("submit-btn").textContent = "提交中…";
  await flushSave(); // 确保字段与焦点序列先落盘
  const auth = state.draft.authority || null;
  const grantId = auth && auth.actor === state.actor ? auth.grantId : null;
  try {
    const r = await api(`/drafts/${state.draft.id}/submit`, {
      method: "POST",
      body: {
        actor: state.actor,
        grantId,
        layoutVersion: state.manifest.layoutVersion,
        styleVersion: state.manifest.version,
        fields: collectFields(),
      },
    });
    recordUiEvent("submit-accepted", { regNo: r.registration.regNo, actor: state.actor, layout: r.registration.layoutVersion });
    renderRegistration(r.registration);
    showAlert("success",
      `登记服务已受理：<b data-testid="accepted-reg-no">${escapeHtml(r.registration.regNo)}</b>，` +
      `签收人 ${escapeHtml(r.registration.signer)}，布局 ${escapeHtml(r.registration.layoutVersion)}。`,
      "submit-result");
    await loadDraft(state.draft.id, { silent: true });
  } catch (err) {
    recordUiEvent("submit-rejected", { code: err.code, message: err.message });
    if (err.networkLost) {
      // 响应在网络层丢失（演练注入）：服务端是否受理未知，保留全部字段与核对状态。
      showAlert("warn",
        `<b>提交后失去响应：</b>浏览器未收到登记服务应答，受理结果未知。表单字段与乙已核对的内容均保留，` +
        `请点击“查回受理编号”从登记详情确认；若服务端已受理，将读到第一次受理编号。`,
        "submit-unknown");
      window.__lastSubmitUnknown = true;
    } else {
      const reg = err.data?.registration;
      if (err.code === "DRAFT_ALREADY_ACCEPTED" && reg) {
        renderRegistration(reg);
        showAlert("warn",
          `<b>该草稿已受理，不能重新登记。</b>第一次受理编号 <b>${escapeHtml(reg.regNo)}</b>，` +
          `签收人 ${escapeHtml(reg.signer)}（${escapeHtml(reg.layoutVersion)}）。原提交资格不恢复。`,
          "submit-result");
      } else {
        showAlert("error", `<b>登记服务拒绝受理（${escapeHtml(err.code || "ERROR")}）：</b>${escapeHtml(err.message)}`, "submit-result");
      }
      await loadDraft(state.draft.id, { silent: true }).catch(() => {});
    }
  } finally {
    state.busy = false;
    $("submit-btn").textContent = "提交确认";
    if (!state.draft?.registration) $("submit-btn").disabled = false;
  }
}

// ------------------------------------------------------------------ actions
const actions = {
  async "new-draft"() {
    const d = await api("/drafts", { method: "POST", body: { actor: "jia", styleVersion: "1.0.0" } });
    state.actor = "jia";
    state.pin = "1.0.0";
    const url = new URL(location.href);
    url.searchParams.set("draft", d.draft.id);
    url.searchParams.set("actor", "jia");
    url.searchParams.set("pin", "1.0.0");
    history.replaceState(null, "", url);
    await loadDraft(d.draft.id, { restoreFocus: true });
    showAlert("info", `已由甲在旧布局 contract@1.0.0 / contract-layout-1 打开待签草稿 ${d.draft.id}，并签发一次确认许可。`, "workflow");
  },

  async "open-contract"(btn) {
    const cid = btn.dataset.contractId;
    const c = (await api("/contracts")).items.find((x) => x.id === cid);
    const d = await api("/drafts", {
      method: "POST",
      body: {
        actor: state.actor === "yi" ? "yi" : "jia",
        styleVersion: state.pin || (state.actor === "jia" ? "1.0.0" : undefined),
        contractId: cid,
        fields: c ? { contractName: c.name, signatories: c.signatories, signDate: c.signDate, amount: String(c.amount ?? ""), manager: c.manager } : {},
      },
    });
    const url = new URL(location.href);
    url.searchParams.set("draft", d.draft.id);
    url.searchParams.set("actor", state.actor);
    if (state.pin) url.searchParams.set("pin", state.pin);
    history.replaceState(null, "", url);
    await loadDraft(d.draft.id, { restoreFocus: true });
  },

  async "open-draft"(btn) {
    const id = btn.dataset.draftId;
    const url = new URL(location.href);
    url.searchParams.set("draft", id);
    history.replaceState(null, "", url);
    await loadDraft(id, { restoreFocus: true });
  },

  "reload-drafts"() { return renderDraftQueue(); },

  cancel() { $("cancel-dialog").showModal(); },
  "cancel-resume"() { $("cancel-dialog").close(); },
  "cancel-discard"() {
    $("cancel-dialog").close();
    showAlert("info", "已取消弹窗；演练环境不删除草稿，字段与焦点序列仍保留在服务端。", "workflow");
  },

  async "request-handover"() {
    if (!state.draft) return;
    const r = await api(`/drafts/${state.draft.id}/handover`, {
      method: "POST",
      body: { fromActor: state.draft.openedBy || "jia", toActor: "yi" },
    });
    await loadDraft(r.draft.id, { silent: true });
    showAlert("info", "交接请求已发起：<b>甲仍持有旧布局的一次确认许可，原签权保留</b>；乙端不能代为提交。", "workflow");
  },

  async takeover() {
    if (!state.draft) return;
    const r = await api(`/drafts/${state.draft.id}/takeover`, {
      method: "POST",
      body: { toActor: "yi", targetVersion: state.manifest.version },
    });
    await loadDraft(r.draft.id, { silent: true });
    showAlert("warn",
      `甲窗已升级到 ${state.manifest.version} / ${state.manifest.layoutVersion}：旧签许可已作废，<b>旧签不得写入</b>。` +
      "请逐项核对迁入字段，完成后乙才会领取新布局确认许可。", "workflow");
    $("verify-box").scrollIntoView({ behavior: "smooth", block: "center" });
  },

  async "verify-migration"() {
    const checked = [...document.querySelectorAll("[data-verify-field]:checked")].map((i) => i.dataset.verifyField);
    const missing = FIELD_KEYS.filter((k) => !checked.includes(k));
    if (missing.length) {
      showAlert("error", `请逐项核对全部迁入字段，尚未核对：${missing.join("、")}`, "workflow");
      return;
    }
    const r = await api(`/drafts/${state.draft.id}/verify-migration`, {
      method: "POST", body: { actor: "yi", checkedFields: checked },
    });
    await loadDraft(r.draft.id, { silent: true });
    showAlert("success", `乙已核对全部迁入字段，领取 <code>${r.draft.authority.grantId}</code>（${r.draft.authority.layoutVersion}），本端现在可以提交。`, "workflow");
  },

  async "lookup-registration"() {
    if (!state.draft) { showAlert("info", "请先打开一张草稿。", "lookup"); return; }
    const r = await api(`/registrations/by-draft/${state.draft.id}`);
    if (r.registration) {
      renderRegistration(r.registration);
      showAlert("success",
        `查回第一次受理编号：<b data-testid="lookup-reg-no">${escapeHtml(r.registration.regNo)}</b>，` +
        `签收人 ${escapeHtml(r.registration.signer)}（${escapeHtml(r.registration.layoutVersion)}）。`, "lookup");
    } else {
      $("registration-card").hidden = true;
      showAlert("warn", "登记详情中没有受理记录：该草稿仍为<b>待提交</b>，已核对字段保持不变。", "lookup");
    }
  },

  async "refresh-draft"() {
    if (!state.draft) return;
    await loadDraft(state.draft.id, { silent: true });
    showAlert("info", "已从登记服务刷新草稿与受理状态。", "lookup");
  },
};

// ------------------------------------------------------------------ wiring
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  recordUiEvent(action, {
    text: (btn.textContent || "").trim().slice(0, 30),
    rect: (() => { const r = btn.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
  });
  const handler = actions[action];
  if (handler) {
    Promise.resolve(handler(btn)).catch((err) => {
      recordUiEvent(action + "-error", { code: err.code, message: err.message });
      showAlert("error", `操作失败（${escapeHtml(err.code || "ERROR")}）：${escapeHtml(err.message)}`, "workflow");
    });
  }
});

$("register-form").addEventListener("submit", onSubmit);

// 焦点序列记录（移动到字段即按顺序记录，末位为最后焦点）。
document.addEventListener("focusin", (e) => {
  const key = e.target?.dataset?.field;
  if (!key) return;
  state.focusTrail = state.focusTrail.filter((k) => k !== key);
  state.focusTrail.push(key);
  renderFocusTrail(state.draft);
  scheduleSave();
});
document.addEventListener("input", (e) => {
  if (e.target?.dataset?.field) scheduleSave();
});

// ------------------------------------------------------------------ boot
async function boot() {
  try {
    state.manifest = await loadChannelStyle("contract", { version: state.pin });
    renderRibbon();
    recordUiEvent("style-loaded", { channel: "contract", version: state.manifest.version, layout: state.manifest.layoutVersion, pin: state.pin });
    await loadContracts();
    const draftId = queryParam("draft");
    const wantNew = queryParam("new") === "1";
    if (draftId) {
      await loadDraft(draftId, { restoreFocus: true });
      await api(`/drafts/${draftId}/session`, {
        method: "POST",
        body: { actor: state.actor, styleVersion: state.manifest.version, layoutVersion: state.manifest.layoutVersion },
      }).catch(() => {});
    } else if (wantNew) {
      await actions["new-draft"]();
    } else {
      $("authority-banner").className = "authority-banner";
      $("authority-banner").innerHTML = `<span class="dot"></span><div>请从左侧合同列表打开登记，或新建甲的旧布局草稿；也可由发布席/验证脚本以 <code>?draft=D-xxxx&amp;actor=jia&amp;pin=1.0.0</code> 打开指定旧窗。</div>`;
    }
    state.bootDone = true;
    window.__contractBooted = true;
  } catch (err) {
    showAlert("error", `工作台初始化失败：${escapeHtml(err.message)}`, "boot");
    throw err;
  }
}
boot();
