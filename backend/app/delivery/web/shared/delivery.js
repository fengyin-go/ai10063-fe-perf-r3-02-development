// 交付台共享客户端：统一 API 封装 + 版本化渠道样式加载器。
// 两个业务入口各自只通过 loadChannelStyle(channel) 注入本渠道的版本化 CSS，
// 页面 HTML 中不硬编码任何其它渠道的样式链接。

export const DELIVERY_API = "/api/delivery";

export async function api(path, options = {}) {
  const init = { method: "GET", headers: {}, ...options };
  if (init.body !== undefined && typeof init.body !== "string") {
    init.body = JSON.stringify(init.body);
    init.headers["Content-Type"] = "application/json";
  }
  let res;
  try {
    res = await fetch(DELIVERY_API + path, init);
  } catch (networkErr) {
    // 网络层失败（含演练中被丢弃的响应 / 请求未到达服务）：
    // 抛出的错误不带 code，调用方据此进入“结果未知”流程。
    networkErr.networkLost = true;
    throw networkErr;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || (data && data.ok === false)) {
    const err = new Error((data && data.message) || `请求失败（HTTP ${res.status}）`);
    err.code = (data && data.code) || `HTTP_${res.status}`;
    err.status = res.status;
    err.data = data || {};
    throw err;
  }
  return data;
}

export function queryParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

export function parsePin(raw) {
  if (!raw) return null;
  const value = String(raw).includes("@") ? String(raw).split("@").pop() : String(raw);
  return /^\d+\.\d+\.\d+$/.test(value) ? value : null;
}

let styleLink = null;

export async function loadChannelStyle(channel, { version = null } = {}) {
  const payload = version
    ? await api(`/channels/${channel}/releases/${version}`)
    : await api(`/channels/${channel}`);
  const manifest = version ? payload.release : payload.active;

  if (!styleLink) {
    styleLink = document.createElement("link");
    styleLink.rel = "stylesheet";
    styleLink.id = "delivery-style-link";
    styleLink.dataset.channel = channel;
    document.head.appendChild(styleLink);
  }
  const href = `${manifest.cssUrl}?build=${encodeURIComponent(manifest.version)}`;
  await new Promise((resolve, reject) => {
    const link = styleLink;
    const onLoad = () => {
      link.removeEventListener("load", onLoad);
      link.removeEventListener("error", onError);
      resolve();
    };
    const onError = () => {
      link.removeEventListener("load", onLoad);
      link.removeEventListener("error", onError);
      reject(new Error(`样式资源加载失败：${href}`));
    };
    link.addEventListener("load", onLoad);
    link.addEventListener("error", onError);
    link.href = href;
    // 命中缓存且已加载时 load 事件可能不再触发：用 sheet 状态兜底。
    if (link.sheet && Array.from(link.sheet.cssRules || []).length >= 0 && link.sheet.href) {
      // 仍等待下一个事件周期，确保 href 切换生效。
      setTimeout(resolve, 0);
    }
  });

  document.documentElement.dataset.styleChannel = channel;
  document.documentElement.dataset.styleVersion = manifest.version;
  document.documentElement.dataset.layoutVersion = manifest.layoutVersion || "";
  document.documentElement.dataset.fontBasePx = String(manifest.fontBasePx || "");
  return manifest;
}

// 供验证脚本读取的点击/动作记录。
export const uiEvents = [];
export function recordUiEvent(action, detail = {}) {
  const entry = { at: new Date().toISOString(), action, ...detail };
  uiEvents.push(entry);
  window.__uiEvents = uiEvents;
  return entry;
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);
}

export function fmtTime(iso) {
  if (!iso) return "—";
  return iso.replace("T", " ").slice(0, 19);
}
