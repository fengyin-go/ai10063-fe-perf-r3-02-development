// 静态反馈台交互：与 frontend/public/desk/main.js 同一套 /api/triage 契约，
// 额外接入 feedback 渠道的版本化样式引导与可观测事件。
import { loadChannelStyle, recordUiEvent, escapeHtml } from "/shared/delivery.js";

const $ = (id) => document.getElementById(id);

function notify(message, error = false) {
  const el = $("status");
  el.textContent = message;
  el.classList.toggle("error", error);
}

async function triageApi(path, data) {
  const response = await fetch(
    `/api/triage${path}`,
    data === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
  );
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : `请求失败（${response.status}）`);
  }
  return response.json();
}

function action(element, event, fn, actionName) {
  let busy = false;
  element.addEventListener(event, async (e) => {
    e.preventDefault();
    recordUiEvent(actionName, { phase: "click", target: element.getAttribute("data-action") || element.id });
    if (busy) return;
    busy = true;
    element.setAttribute("aria-busy", "true");
    try {
      await fn();
    } catch (err) {
      notify(err.message, true);
      recordUiEvent(actionName, { phase: "error", message: err.message });
    } finally {
      busy = false;
      element.removeAttribute("aria-busy");
    }
  });
}

function list(items, render, empty) {
  const nodes = items.map((item) => {
    const article = document.createElement("article");
    render(article, item);
    return article;
  });
  $("items").replaceChildren(...(nodes.length ? nodes : [empty]));
}

let selected;
function select(item) {
  selected = item.id;
  $("result").hidden = false;
  $("prediction").textContent =
    `${item.suggested || "证据不足，待人工复核"} · 样本相似度 ${Math.round((item.score || 0) * 100)}%`;
  $("example").textContent = item.example ? `相近样本：${item.example}` : "没有相同的文本特征";
  $("label").value = item.reviewed || item.suggested || "";
}

async function refresh() {
  const data = await triageApi("/recent");
  if (!$("label").options.length) {
    $("label").replaceChildren(
      new Option("请选择主题", ""),
      ...data.labels.map((t) => new Option(t, t)),
    );
  }
  list(
    data.items,
    (el, row) => {
      const text = document.createElement("p");
      text.textContent = row.text;
      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary";
      open.textContent = row.reviewed ? `查看复核 · ${row.reviewed}` : `复核 · ${row.suggested || "待判断"}`;
      open.onclick = () => {
        recordUiEvent("open-feedback", { id: row.id });
        select(row);
      };
      el.append(text, open);
    },
    document.createTextNode("尚无反馈。"),
  );
}

async function bootStyle() {
  const pin = new URLSearchParams(location.search).get("pin");
  const version = pin && /^\d+\.\d+\.\d+$/.test(pin) ? pin : null;
  const manifest = await loadChannelStyle("feedback", { version });
  $("style-badge").textContent = `feedback@${manifest.version} · ${manifest.layoutVersion} · ${manifest.fontBasePx}px`;
  $("style-meta").innerHTML =
    `样式资源：<code>${escapeHtml(manifest.cssUrl)}</code>（仅 feedback 渠道）；` +
    `build=${escapeHtml(manifest.version)}，兼容契约动作：${manifest.contract.actions.map((a) => a.action).join(" / ")}`;
  recordUiEvent("style-loaded", { channel: "feedback", version: manifest.version, layout: manifest.layoutVersion, href: manifest.cssUrl });
}

action($("form"), "submit", async () => {
  const item = await triageApi("/predict", { text: $("message").value });
  await refresh();
  select(item);
  notify("预测已保存");
}, "predict");

action($("review"), "submit", async () => {
  if (!$("label").value) throw new Error("请选择确认的主题");
  await triageApi(`/${selected}/review`, { label: $("label").value });
  await refresh();
  notify("复核已保存，后续判断将使用该样本");
}, "review");

bootStyle()
  .then(() => refresh())
  .catch((err) => notify(`样式或数据初始化失败：${err.message}`, true));
refresh().catch((e) => notify(e.message, true));
