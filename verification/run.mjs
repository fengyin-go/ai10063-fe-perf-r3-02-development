// 验证总入口：启动集成后端（FastAPI :8011）→ 启动 Chromium →
// 顺序执行五个场景 → 写出 reports/verification-report.{json,md} → 清理进程。
// 用法：node run.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { Report } from "./lib/report.mjs";
import { launchBrowser } from "./lib/browser.mjs";
import { sleep } from "./lib/api.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, "..");
const BACKEND_DIR = path.join(WORKSPACE, "backend");
const VENV_PY = path.join(BACKEND_DIR, ".venv", "bin", "python");
const PORT = Number(process.env.VERIFY_PORT || 8011);
const BASE_URL = `http://127.0.0.1:${PORT}`;
process.env.BASE_URL = BASE_URL;
const REPORT_DIR = path.join(__dirname, "reports");
const SHOT_DIR = path.join(REPORT_DIR, "screenshots");

fs.mkdirSync(SHOT_DIR, { recursive: true });
for (const f of fs.readdirSync(SHOT_DIR)) {
  if (f.endsWith(".png")) fs.rmSync(path.join(SHOT_DIR, f));
}
for (const f of ["verification-report.json", "verification-report.md", "server.log"]) {
  try { fs.rmSync(path.join(REPORT_DIR, f)); } catch { /* ignore */ }
}
// 干净的交付状态（资产包在 /workspace/delivery/releases，不受影响）。
try { fs.rmSync(path.join(WORKSPACE, "delivery", "state.json"), { force: true }); } catch { /* ignore */ }

function startServer() {
  const log = fs.createWriteStream(path.join(REPORT_DIR, "server.log"), { flags: "a" });
  const child = spawn(VENV_PY, ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(PORT)], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DELIVERY_HOME: path.join(WORKSPACE, "delivery"), PYTHONUNBUFFERED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => log.write(`[out] ${d}`));
  child.stderr.on("data", (d) => log.write(`[err] ${d}`));
  return child;
}

async function waitHealthy(timeoutMs = 40000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return true;
      lastErr = `health ${res.status}`;
    } catch (e) { lastErr = e.message; }
    await sleep(500);
  }
  throw new Error(`后端未在 ${timeoutMs}ms 内就绪：${lastErr}；见 reports/server.log`);
}

const SCENARIOS = [
  ["01 视口直开与渠道样式隔离", "./scenarios/01-viewport-isolation.mjs"],
  ["02 独立发布回滚·几何/点击/偏移/字段保留", "./scenarios/02-release-geometry.mjs"],
  ["03 甲乙签权分支（保留原签权 / 升级接手）", "./scenarios/03-authority-branches.mjs"],
  ["04 响应丢失两变体与回退回读", "./scenarios/04-drill-lost-response.mjs"],
  ["05 回退确认核销两路径与日志延迟", "./scenarios/05-drill-writeoff.mjs"],
];

const server = startServer();
let browser;
let exitCode = 0;

try {
  await waitHealthy();
  console.log(`[run] 后端就绪 ${BASE_URL}`);
  browser = await launchBrowser();
  const version = await browser.version();
  console.log(`[run] Chromium ${version}`);

  const report = new Report(REPORT_DIR);
  report.browserVersion = version;

  for (const [title, modPath] of SCENARIOS) {
    console.log(`\n===== ${title} =====`);
    const section = { name: title, checks: [], shots: [], startedAt: new Date().toISOString() };
    report.sections.push(section);
    try {
      const mod = await import(modPath);
      await mod.default({ browser, report, section, base: BASE_URL });
      report.check(`场景「${title}」执行完成无未捕获异常`, true, {}, section);
    } catch (err) {
      console.error(`[scenario failed] ${title}:`, err);
      report.check(`场景「${title}」执行完成无未捕获异常`, false, {
        error: String(err && err.stack ? err.stack.slice(0, 2000) : err),
      }, section);
      exitCode = 1;
    }
    section.finishedAt = new Date().toISOString();
  }

  const summary = report.write();
  console.log(`\n[run] 断言 ${summary.passed} 通过 / ${summary.failed} 失败 / 共 ${summary.total}`);
  console.log(`[run] 报告：${path.join(REPORT_DIR, "verification-report.md")}`);
  if (summary.failed > 0) exitCode = 1;
} catch (err) {
  console.error("[run] 致命错误：", err);
  exitCode = 2;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill("SIGTERM");
  await sleep(800);
  try { server.kill("SIGKILL"); } catch { /* ignore */ }
  process.exit(exitCode);
}
