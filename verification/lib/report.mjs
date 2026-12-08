// 验证报告收集器：所有断言、证据与截图路径汇总为 JSON + Markdown。
import fs from "node:fs";
import path from "node:path";

export class Report {
  constructor(outDir) {
    this.outDir = outDir;
    this.shotDir = path.join(outDir, "screenshots");
    fs.mkdirSync(this.shotDir, { recursive: true });
    this.checks = [];
    this.sections = [];
    this.evidence = {};
    this.evidence.put = (key, value) => { this.evidence[key] = value; };
    this.shots = [];
    this.startedAt = new Date().toISOString();
  }

  section(name, fn) {
    const s = { name, startedAt: new Date().toISOString(), checks: [] };
    this.sections.push(s);
    return Promise.resolve(fn(s)).finally(() => {
      s.finishedAt = new Date().toISOString();
    });
  }

  check(name, cond, detail = {}, section = null) {
    const c = {
      name,
      pass: Boolean(cond),
      detail: typeof detail === "string" ? { message: detail } : detail,
      at: new Date().toISOString(),
    };
    this.checks.push(c);
    if (section) section.checks.push(c);
    const tag = c.pass ? "PASS" : "FAIL";
    console.log(`  [${tag}] ${name}`);
    if (!c.pass) console.log(`         ${JSON.stringify(c.detail).slice(0, 500)}`);
    return c;
  }

  evidencePut(key, value) {
    this.evidence[key] = value;
  }

  async shot(page, name, section = null) {
    const file = `${name}.png`;
    const full = path.join(this.shotDir, file);
    await page.screenshot({ path: full });
    this.shots.push({ name, file: `screenshots/${file}` });
    if (section) section.shots = [...(section.shots || []), `screenshots/${file}`];
    return full;
  }

  get failedCount() {
    return this.checks.filter((c) => !c.pass).length;
  }
  get passedCount() {
    return this.checks.filter((c) => c.pass).length;
  }

  write() {
    this.finishedAt = new Date().toISOString();
    const summary = {
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      total: this.checks.length,
      passed: this.passedCount,
      failed: this.failedCount,
      checks: this.checks,
      sections: this.sections.map((s) => ({ name: s.name, checks: s.checks.length, failed: s.checks.filter((c) => !c.pass).length, shots: s.shots || [] })),
      evidence: this.evidence,
      screenshots: this.shots,
    };
    fs.writeFileSync(path.join(this.outDir, "verification-report.json"), JSON.stringify(summary, null, 2), "utf-8");

    const md = [];
    md.push("# 样式独立交付与合同登记交接 —— 真实视口验证报告");
    md.push("");
    md.push(`- 开始：${this.startedAt}`);
    md.push(`- 结束：${this.finishedAt}`);
    md.push(`- 断言：**${this.passedCount} 通过 / ${this.failedCount} 失败 / 共 ${this.checks.length}**`);
    md.push(`- 视口：390×844（移动）与 1280×800（桌面），Chromium ${this.browserVersion || ""}`);
    md.push("");
    for (const s of this.sections) {
      md.push(`## ${s.name}`);
      for (const c of s.checks) {
        md.push(`- ${c.pass ? "✅" : "❌"} **${c.name}**`);
        if (!c.pass) md.push(`  - 详情：\`\`\`json\n${JSON.stringify(c.detail, null, 2).slice(0, 2000)}\n  \`\`\``);
      }
      if (s.shots?.length) md.push(`- 截图：${s.shots.map((p) => `[\`${path.basename(p)}\`](./${p})`).join(" · ")}`);
      md.push("");
    }
    md.push("## 关键证据（服务端回读）");
    md.push("```json");
    md.push(JSON.stringify(this.evidence, null, 2).slice(0, 12000));
    md.push("```");
    fs.writeFileSync(path.join(this.outDir, "verification-report.md"), md.join("\n"), "utf-8");
    return summary;
  }
}
