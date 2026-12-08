// 发布席控制台：渠道发布/回滚、兼容检查、字号列车、演练故障、草稿核销。
import { api, escapeHtml, fmtTime } from "/shared/delivery.js";

const $ = (id) => document.getElementById(id);
const state = { channels: [], selectedDraft: new URLSearchParams(location.search).get("draft") || null };

function flash(message, kind = "info") {
  const el = $("flash");
  el.innerHTML = `<div class="alert alert-${kind}" style="margin:0">${escapeHtml(message)}</div>`;
  clearTimeout(flash._t);
  flash._t = setTimeout(() => { el.innerHTML = ""; }, 5000);
}
function consoleAlert(kind, html) {
  const el = $("console-alert");
  el.hidden = false;
  el.className = `alert alert-${kind}`;
  el.innerHTML = html;
}
function clearConsoleAlert() { $("console-alert").hidden = true; }

// --------------------------------------------------------------- channels
async function loadChannels() {
  const data = await api("/channels");
  state.channels = data.channels;
  $("channel-cards").innerHTML = data.channels.map((ch) => {
    const active = ch.active;
    const others = ch.releases.filter((r) => r.version !== active.version);
    const confirmId = `confirm-layout-${ch.channel}`;
    return `
    <div class="card" id="channel-card-${ch.channel}">
      <h2>${ch.channel === "feedback" ? "入口 A · 静态反馈台" : "入口 B · 合同列表"}
        <span class="badge ${ch.channel === "feedback" ? "green" : "blue"}">active ${escapeHtml(active.version)}</span>
        <span class="badge amber">${escapeHtml(active.layoutVersion)}</span>
      </h2>
      <p class="muted" style="font-size:12px;margin:4px 0">
        字号 ${active.fontBasePx}px · 资源 <code>${escapeHtml(active.cssUrl)}</code><br>
        ${escapeHtml(ch.ownership)}
      </p>
      <div class="row">
        ${others.map((r) => `
          <button class="btn btn-secondary btn-sm" data-action="publish-version"
            data-channel="${ch.channel}" data-version="${escapeHtml(r.version)}"
            data-layout="${escapeHtml(r.layoutVersion || "")}">
            发布 ${escapeHtml(r.version)}${r.layoutVersion !== active.layoutVersion ? "（布局变）" : ""}
          </button>`).join("")}
      </div>
      <div class="row">
        <label style="font-size:12px;display:flex;gap:6px;align-items:center">
          <input type="checkbox" id="${confirmId}" data-confirm-layout="${ch.channel}">
          已确认布局换位与签权迁移策略（layout-changed）
        </label>
      </div>
      <div class="row">
        <button class="btn btn-warn btn-sm" data-action="rollback-prev" data-channel="${ch.channel}"
          ${ch.previous ? "" : "disabled"}>回滚到上一版本${ch.previous ? `（${escapeHtml(ch.previous)}）` : ""}</button>
        ${ch.history.filter((h) => h.action !== "seed").slice(0, 4).map((h) => `
          <button class="btn btn-ghost btn-sm" data-action="rollback-version" data-channel="${ch.channel}" data-version="${escapeHtml(h.from || h.to)}"
            title="从 ${escapeHtml(h.to)} 回退">回滚 ${escapeHtml(h.to)} → ${escapeHtml(h.from || "?")}</button>`).join("")}
      </div>
      <ul class="history" style="margin:8px 0 0;padding-left:18px">
        ${ch.history.slice(0, 8).map((h) => `<li><span class="muted">${escapeHtml(fmtTime(h.at))}</span>
          <b>${escapeHtml(h.action)}</b> ${escapeHtml(h.from ? h.from + " → " : "")}${escapeHtml(h.to)}
          ${h.compatVerdict ? `<span class="badge ${h.compatVerdict === "compatible" ? "green" : h.compatVerdict === "layout-changed" ? "amber" : "red"}">${escapeHtml(h.compatVerdict)}</span>` : ""}
          <span class="muted">${escapeHtml(h.actor || "")}</span></li>`).join("")}
      </ul>
    </div>`;
  }).join("");
}

async function runCompat() {
  const channel = $("compat-channel").value;
  const from = $("compat-from").value.trim();
  const to = $("compat-to").value.trim();
  try {
    const r = await api(`/compat/check?channel=${encodeURIComponent(channel)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    const rep = r.report;
    const color = rep.verdict === "compatible" ? "green" : rep.verdict === "layout-changed" ? "amber" : "red";
    $("compat-report").innerHTML = `
      <div class="row"><span class="badge ${color}">${rep.verdict}</span>
        <span>${escapeHtml(rep.fromLayout)} → ${escapeHtml(rep.toLayout)}；字号 ${rep.fontChanged ? "变化" : "不变"}；视觉顺序 ${rep.layoutChanged ? "互换" : "不变"}</span></div>
      <ul class="checklist">${rep.checks.map((c) => `<li><span class="${c.ok ? "ok" : "bad"}">${c.ok ? "✓" : "✗"}</span>
        <span><b>${escapeHtml(c.name)}</b>：${escapeHtml(c.detail)}</span></li>`).join("")}</ul>
      <div class="alert alert-${rep.verdict === "compatible" ? "ok" : rep.verdict === "layout-changed" ? "warn" : "err"}" style="margin-top:8px">${escapeHtml(rep.recommendation)}</div>`;
  } catch (err) {
    $("compat-report").innerHTML = `<div class="alert alert-err">${escapeHtml(err.message)}</div>`;
  }
}

// --------------------------------------------------------------- trains / drill
async function loadTrains() {
  const r = await api("/trains");
  const tok = r.tokens["common-font"];
  $("train-view").innerHTML = `
    <div class="kv">
      <dt>当前可服务</dt><dd><span class="badge green">common-font@${escapeHtml(tok.active)}</span>（保留策略 ${escapeHtml(tok.retention)}）</dd>
      <dt>版本服务状态</dt><dd>${Object.entries(tok.servable).map(([v, on]) =>
        `<span class="badge ${on ? "green" : "red"}" style="margin-right:6px">${v} ${on ? "可服务" : "已下线 410"}</span>`).join("")}</dd>
    </div>`;
}

async function loadDrillState() {
  const r = await api("/drill/state");
  $("drill-state").textContent = `故障：delayLog=${r.faults.delayLog ? "开" : "关"}；延迟日志 ${r.pendingLogCount} 条；草稿 ${r.draftCount}；受理 ${r.registrationCount}`;
  $("fault-delay-log").checked = !!r.faults.delayLog;
}

async function loadEvents() {
  const r = await api("/events");
  $("event-stream").innerHTML = r.items.slice(0, 40).map((e) =>
    `<li><span class="muted">${escapeHtml(fmtTime(e.at))}</span> <b>${escapeHtml(e.type)}</b>
     <span class="muted">${escapeHtml(e.actor || "")}${e.draftId ? " · " + escapeHtml(e.draftId) : ""}</span>
     ${escapeHtml(e.detail || "")}</li>`).join("");
}

// --------------------------------------------------------------- drafts table + writeoff
async function loadDraftTable() {
  const r = await api("/drafts");
  const sel = $("wo-draft-select");
  const prev = state.selectedDraft;
  sel.innerHTML = r.items.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.id)} · ${escapeHtml(d.title || "")} · ${escapeHtml(d.status)}</option>`).join("");
  if (prev && r.items.some((d) => d.id === prev)) sel.value = prev;
  else if (r.items.length) { state.selectedDraft = r.items[0].id; sel.value = state.selectedDraft; }
  $("draft-rows").innerHTML = r.items.length ? r.items.map((d) => {    const auth = d.authorityView;
    const who = d.registration ? `${d.registration.signer} / ${d.registration.regNo}`
      : auth ? `${ACTOR(auth.actor)} · ${auth.layoutVersion}` : d.migration ? "待乙核对" : "—";
    const wo = d.writeoffId ? `<span class="badge ${d.status === "written_off" ? "green" : "amber"}">${escapeHtml(d.writeoffId)}</span>` : `<span class="muted">未核销</span>`;
    return `<tr>
      <td><button class="btn btn-ghost btn-sm" data-action="select-draft" data-draft-id="${escapeHtml(d.id)}">${escapeHtml(d.id)}</button></td>
      <td>${escapeHtml(d.title || "")}</td>
      <td><span class="badge gray">${escapeHtml(d.status)}</span></td>
      <td>${escapeHtml(who)}</td>
      <td>${d.registration ? `<span class="badge green">${escapeHtml(d.registration.regNo)}</span>` : `<span class="muted">无</span>`}</td>
      <td>${wo}</td>
      <td style="white-space:nowrap">
        <a class="btn btn-secondary btn-sm" target="_blank" href="/contracts/?draft=${encodeURIComponent(d.id)}&actor=jia&pin=${encodeURIComponent(d.pinnedStyle.version)}">甲旧窗</a>
        <a class="btn btn-secondary btn-sm" target="_blank" href="/contracts/?draft=${encodeURIComponent(d.id)}&actor=yi">乙新窗</a>
      </td></tr>`;
  }).join("") : `<tr><td colspan="7" class="muted">暂无草稿</td></tr>`;
  if (state.selectedDraft) await renderWriteoff();
}
function ACTOR(a) { return { jia: "甲", yi: "乙", seat: "发布席" }[a] || a; }

async function renderWriteoff() {
  const id = state.selectedDraft;
  const body = $("wo-body");
  if (!id) { body.innerHTML = `<p class="muted">请选择草稿。</p>`; return; }
  const [dR, regR, logR, woR] = await Promise.all([
    api(`/drafts/${id}`),
    api(`/registrations/by-draft/${id}`),
    api(`/logs?draftId=${encodeURIComponent(id)}`),
    api("/writeoffs"),
  ]);
  const d = dR.draft;
  const reg = regR.registration;
  const logs = logR.items;
  const pending = logR.pending || [];
  const wos = woR.items.filter((w) => w.draftId === id);
  const confirmedWo = wos.find((w) => w.status === "confirmed");
  const pendingWo = wos.find((w) => w.status === "pending_verification");
  const acceptLog = logs.find((l) => l.action === "registration_accepted");
  const logMatch = reg && acceptLog ? (acceptLog.actor === reg.actor && acceptLog.layoutVersion === reg.layoutVersion && acceptLog.regNo === reg.regNo) : null;

  body.innerHTML = `
    <div class="kv">
      <dt>草稿</dt><dd><b>${escapeHtml(d.id)}</b> · ${escapeHtml(d.title || "")} · 状态 <span class="badge gray">${escapeHtml(d.status)}</span></dd>
      <dt>甲锁定样式</dt><dd><code>${escapeHtml(d.pinnedStyle.version)}</code> / ${escapeHtml(d.pinnedStyle.layoutVersion)}</dd>
      <dt>当前权威</dt><dd>${d.authorityView ? `${ACTOR(d.authorityView.actor)} · ${escapeHtml(d.authorityView.layoutVersion)} · ${escapeHtml(d.authorityView.grantId)}（${escapeHtml(d.authorityView.grantState)}）` : "无（迁移待核对或已受理）"}</dd>
    </div>

    <h3>登记详情（回执先于日志持久化）</h3>
    ${reg ? `
      <div class="alert alert-ok" data-testid="wo-reg-card">
        <div class="kv" style="margin:0">
          <dt>第一次受理编号</dt><dd><b id="wo-reg-no">${escapeHtml(reg.regNo)}</b></dd>
          <dt>签收人</dt><dd id="wo-signer"><b>${escapeHtml(reg.signer)}</b>（${escapeHtml(reg.actor)}）</dd>
          <dt>布局版本</dt><dd id="wo-layout">${escapeHtml(reg.layoutVersion)} · 样式 ${escapeHtml(reg.styleVersion || "—")}</dd>
          <dt>受理时间</dt><dd>${escapeHtml(fmtTime(reg.acceptedAt))}</dd>
          <dt>回执</dt><dd class="mono">${escapeHtml(reg.receipt?.receiptId || "")}（不可变）</dd>
        </div>
      </div>` : `<div class="alert alert-warn" id="wo-no-receipt">登记详情中尚无受理回执：该草稿仍为待提交（可能提交未到达服务）。</div>`}

    <h3>操作日志（仅追加；延迟投递）</h3>
    <div class="row">
      <span class="badge ${pending.length ? "amber" : "green"}" id="pending-log-count">可见 ${logs.length} 条 · 延迟中 ${pending.length} 条</span>
      ${pending.length ? `<span class="muted">延迟条目：${pending.map((l) => escapeHtml(l.id)).join(", ")}</span>` : ""}
    </div>
    <div style="overflow:auto"><table>
      <thead><tr><th>日志ID</th><th>时间</th><th>动作</th><th>签收人</th><th>布局版本</th><th>受理编号</th></tr></thead>
      <tbody id="wo-log-rows">
      ${logs.length ? logs.map((l) => `<tr data-log-id="${escapeHtml(l.id)}">
        <td class="mono">${escapeHtml(l.id)}</td><td class="nowrap">${escapeHtml(fmtTime(l.at))}</td>
        <td>${escapeHtml(l.action)}</td><td id="log-signer-${escapeHtml(l.id)}">${escapeHtml(l.signer || l.actor || "—")}</td>
        <td id="log-layout-${escapeHtml(l.id)}">${escapeHtml(l.layoutVersion || "—")}</td>
        <td>${escapeHtml(l.regNo || "—")}</td></tr>`).join("")
        : `<tr><td colspan="6" class="muted">日志尚未出现（可能处于延迟投递）。</td></tr>`}
      </tbody></table></div>
    ${confirmedWo && confirmedWo.basis === "receipt" && acceptLog ? `
      <div class="alert ${logMatch ? "alert-ok" : "alert-err"}" id="receipt-log-crosscheck">
        日志到达后的核对（仅核对，不改回执）：${logMatch ? "一致 ✓" : "不一致 ✗"} ——
        回执签收人 ${escapeHtml(reg.signer)} / ${escapeHtml(reg.layoutVersion)}；
        日志签收人 ${escapeHtml(acceptLog.signer)} / ${escapeHtml(acceptLog.layoutVersion)}（${escapeHtml(acceptLog.id)}）。
      </div>` : ""}

    <h3>核销单</h3>
    ${wos.length ? `<table><thead><tr><th>核销单</th><th>依据</th><th>状态</th><th>受理编号</th><th>核对</th></tr></thead><tbody>
      ${wos.map((w) => `<tr>
        <td class="mono">${escapeHtml(w.id)}</td><td>${escapeHtml(w.basis)}</td>
        <td><span class="badge ${w.status === "confirmed" ? "green" : "amber"}">${escapeHtml(w.status)}</span></td>
        <td>${escapeHtml(w.regNo || "—")}</td>
        <td>${w.logCrossCheck ? (w.logCrossCheck.matched ? "日志核对一致" : "核对不一致") : "—"}</td>
      </tr>`).join("")}</tbody></table>` : `<p class="muted">尚无核销单。</p>`}

    <div id="wo-alert"></div>
    <div class="row" style="margin-top:12px">
      <button class="btn btn-ok" data-action="wo-receipt" id="btn-wo-receipt" ${!reg || confirmedWo ? "disabled" : ""}>凭登记详情回执先核销</button>
      <button class="btn btn-warn" data-action="wo-pending" id="btn-wo-pending" ${confirmedWo || pendingWo ? "disabled" : ""}>保留回退确认 · 待日志核受理人</button>
      <button class="btn btn-primary" data-action="wo-confirm-log" id="btn-wo-confirm-log" ${pendingWo && acceptLog ? "" : "disabled"}>日志已到 · 核对受理人后核销</button>
      <button class="btn btn-danger" data-action="wo-close" id="btn-wo-close">尝试结案（不得重新登记）</button>
    </div>`;
}

function woAlert(kind, html) {
  const el = $("wo-alert");
  el.innerHTML = `<div class="alert alert-${kind}">${html}</div>`;
}

async function refreshAll() {
  await Promise.all([loadChannels(), loadTrains(), loadDrillState(), loadDraftTable(), loadEvents()]);
}

// --------------------------------------------------------------- events
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  try {
    switch (action) {
      case "compat-check": await runCompat(); break;
      case "activate-train": {
        await api("/trains/common-font/activate", { method: "POST", body: { version: "1.1.0" } });
        flash("公共字号令牌 1.1.0 已激活，1.0.0 标记下线（410）");
        await loadTrains(); await loadDrillState();
        break;
      }
      case "set-faults": {
        const delayLog = $("fault-delay-log").checked;
        const r = await api("/drill/faults", { method: "POST", body: { delayLog } });
        flash(`故障开关已应用：delayLog=${r.faults.delayLog}`);
        await loadDrillState();
        break;
      }
      case "release-logs": {
        const r = await api("/drill/release-logs", { method: "POST" });
        flash(`已释放 ${r.released.length} 条延迟日志`);
        await refreshAll();
        break;
      }
      case "reset-all": {
        if (!confirm("重置交付状态？将清空草稿/受理/日志/核销并把渠道指针恢复到种子版本。")) break;
        await api("/drill/reset", { method: "POST" });
        state.selectedDraft = null;
        history.replaceState(null, "", "/release/");
        clearConsoleAlert();
        await refreshAll();
        flash("交付状态已重置");
        break;
      }
      case "publish-version": {
        const channel = btn.dataset.channel;
        const version = btn.dataset.version;
        const confirmed = $(`confirm-layout-${channel}`)?.checked;
        try {
          const r = await api(`/channels/${channel}/publish`, {
            method: "POST", body: { version, confirmLayoutChange: !!confirmed, actor: "release-seat" },
          });
          await refreshAll();
          consoleAlert("ok", `已发布 <b>${channel}@${r.active.version}</b>（${r.active.layoutVersion}）；兼容判定：${r.compat.verdict}。`);
          flash(`${channel} 发布 ${version} 成功`);
        } catch (err) {
          await refreshAll();
          if (err.code === "LAYOUT_CHANGE_CONFIRM_REQUIRED") {
            consoleAlert("warn", `发布被兼容门拦截：${escapeHtml(err.message)} 请勾选“已确认布局换位与签权迁移策略”后重试。`);
          } else {
            consoleAlert("err", `发布失败（${escapeHtml(err.code)}）：${escapeHtml(err.message)}`);
          }
        }
        break;
      }
      case "rollback-prev": {
        const channel = btn.dataset.channel;
        const r = await api(`/channels/${channel}/rollback`, { method: "POST", body: { actor: "release-seat" } });
        consoleAlert("ok", `<b>${channel}</b> 已回滚：${r.previous} → <b>${r.active.version}</b>（${r.active.layoutVersion}）；兼容判定 ${r.compat.verdict}。`);
        flash(`${channel} 回滚到 ${r.active.version}`);
        await refreshAll();
        break;
      }
      case "rollback-version": {
        const channel = btn.dataset.channel;
        const version = btn.dataset.version;
        const r = await api(`/channels/${channel}/rollback`, { method: "POST", body: { version, actor: "release-seat" } });
        consoleAlert("ok", `<b>${channel}</b> 已回滚到 <b>${r.active.version}</b>（${r.active.layoutVersion}）。`);
        flash(`${channel} 回滚到 ${version}`);
        await refreshAll();
        break;
      }
      case "select-draft": {
        state.selectedDraft = btn.dataset.draftId;
        $("wo-draft-select").value = state.selectedDraft;
        history.replaceState(null, "", `/release/?draft=${encodeURIComponent(state.selectedDraft)}`);
        await renderWriteoff();
        break;
      }
      case "wo-refresh": await renderWriteoff(); await loadDraftTable(); break;
      case "wo-receipt": {
        let msg, kind = "ok";
        try {
          const wo = await api("/writeoffs", { method: "POST", body: { draftId: state.selectedDraft, basis: "receipt" } });
          msg = `核销单 ${wo.writeoff.id} 已凭登记回执 ${wo.writeoff.regNo} 核销；日志到达后仅作核对。`;
        } catch (err) { kind = "err"; msg = `凭回执核销失败（${escapeHtml(err.code)}）：${escapeHtml(err.message)}`; }
        await refreshAll();
        woAlert(kind, msg);
        break;
      }
      case "wo-pending": {
        let msg, kind = "warn";
        try {
          const wo = await api("/writeoffs", { method: "POST", body: { draftId: state.selectedDraft, basis: "awaiting_log" } });
          msg = `回退确认 ${wo.writeoff.id} 已保留待核：在操作日志出现实际受理人之前不结案。`;
        } catch (err) { kind = "err"; msg = `保留待核失败（${escapeHtml(err.code)}）：${escapeHtml(err.message)}`; }
        await refreshAll();
        woAlert(kind, msg);
        break;
      }
      case "wo-confirm-log": {
        let msg, kind = "ok";
        const pending = (await api("/writeoffs")).items.find((w) => w.draftId === state.selectedDraft && w.status === "pending_verification");
        if (!pending) { await refreshAll(); woAlert("err", "没有待核核销单。"); break; }
        try {
          const wo = await api(`/writeoffs/${pending.id}/confirm`, { method: "POST", body: {} });
          const mc = wo.writeoff.logCrossCheck;
          msg = `核销单 ${wo.writeoff.id} 已凭日志核销；核对${mc.matched ? "一致" : "不一致"}：提交人 ${mc.regSigner}/${mc.logSigner}，布局 ${mc.regLayout}/${mc.logLayout}。后到日志未改变已确认提交人。`;
        } catch (err) { kind = "err"; msg = `日志核对失败（${escapeHtml(err.code)}）：${escapeHtml(err.message)}`; }
        await refreshAll();
        woAlert(kind, msg);
        break;
      }
      case "wo-close": {
        let msg, kind = "err";
        try {
          await api(`/drafts/${state.selectedDraft}/close-case`, { method: "POST", body: { actor: "seat" } });
          kind = "ok"; msg = "结案完成（该草稿无受理记录）。";
        } catch (err) {
          const reg = err.data?.registration;
          msg = `结案被阻止（${escapeHtml(err.code)}）：${escapeHtml(err.message)}${reg ? ` 受理编号 ${escapeHtml(reg.regNo)}，签收人 ${escapeHtml(reg.signer)}。` : ""} 未产生新的登记。`;
        }
        await refreshAll();
        woAlert(kind, msg);
        break;
      }
      default: break;
    }
  } catch (err) {
    flash(`操作失败：${err.message}`, "err");
    consoleAlert("err", `${escapeHtml(err.code || "ERROR")}：${escapeHtml(err.message)}`);
  }
});

$("wo-draft-select").addEventListener("change", async (e) => {
  state.selectedDraft = e.target.value || null;
  history.replaceState(null, "", state.selectedDraft ? `/release/?draft=${encodeURIComponent(state.selectedDraft)}` : "/release/");
  await renderWriteoff();
});

// 延迟日志可能由验证脚本在其它页面触发释放；提供手动刷新即可，不做轮询。
(async function boot() {
  try {
    await refreshAll();
    if (state.selectedDraft) await renderWriteoff();
    await runCompat();
  } catch (err) {
    consoleAlert("err", `控制台初始化失败：${err.message}`);
  }
})();
