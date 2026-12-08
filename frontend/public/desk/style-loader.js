// 既有静态反馈台（frontend/public/desk）接入 feedback 渠道的版本化样式交付。
// 页面初始仍带本地 ./desk.css 作为离线兜底；引导成功后把同一个 <link> 的 href
// 切换为交付渠道当前活跃的不可变版本包。本脚本只请求 feedback 渠道清单与样式，
// 不会触碰 contract 渠道资源。
(async function styleBootstrap() {
  const link =
    document.getElementById("desk-fallback-style") ||
    document.querySelector('link[href="./desk.css"]');
  try {
    const res = await fetch("/api/delivery/channels/feedback");
    if (!res.ok) return;
    const data = await res.json();
    const manifest = data && data.active;
    if (!manifest || !manifest.cssUrl) return;
    const href = `${manifest.cssUrl}?build=${encodeURIComponent(manifest.version)}`;
    if (link) {
      link.href = href;
      link.dataset.deliveryChannel = "feedback";
      link.dataset.deliveryVersion = manifest.version;
    } else {
      const injected = document.createElement("link");
      injected.rel = "stylesheet";
      injected.href = href;
      document.head.appendChild(injected);
    }
    document.documentElement.dataset.styleChannel = "feedback";
    document.documentElement.dataset.styleVersion = manifest.version;
    document.documentElement.dataset.layoutVersion = manifest.layoutVersion || "";
  } catch (err) {
    // 交付服务不可用时保留 desk.css，静态反馈台仍可打开。
    console.warn("feedback style delivery unavailable, fallback to desk.css", err);
  }
})();
