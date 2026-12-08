# 两处入口的独立样式交付、兼容检查与合同登记交接演练

本目录在既有「AI 智能合同审查台」（FastAPI + Vue 3）之上，新建了一套
**按入口渠道独立发布/回滚的版本化样式交付能力**，并把题目中的
「公共字号更新 → 新旧窗口并存 → 甲/乙布局交接 → 响应丢失 → 回退回读 → 发布席核销」
全部落成可运行、可自动复验的系统与 Playwright 真视口测试。

- 两个入口：
  - **反馈台（入口 A，渠道 `feedback`）**：`http://127.0.0.1:8000/feedback/`（交付台版，功能同既有 `/desk/`）；
    仓库原静态反馈台 `frontend/public/desk` 已挂载为 `/desk/` 并接入同一渠道的版本化样式引导。
  - **合同列表 / 合同登记工作台（入口 B，渠道 `contract`）**：`http://127.0.0.1:8000/contracts/`。
  - 发布席 / 回退确认核销台：`http://127.0.0.1:8000/release/`；门户：`http://127.0.0.1:8000/`。
- 一键复验（自动起后端 `:8011`、Chromium，跑 390×844 与 1280×800 真实视口）：

  ```bash
  bash /workspace/scripts/verify.sh
  # 或 cd /workspace/verification && node run.mjs
  ```

  产物：`verification/reports/verification-report.md`、`verification-report.json`、
  `verification/reports/screenshots/01..31-*.png`、`verification/reports/server.log`、`run-console.log`。

- 人工启动集成服务（`:8000`，含全部页面与 API）：

  ```bash
  bash /workspace/scripts/serve-delivery.sh
  ```

- 发布席命令行：`scripts/style-release.sh channels|compat|publish|rollback|reset`。

> 本机为无 root 的 arm64 容器，Chromium 缺系统库时已用
> `scripts/setup-chrome-libs.sh` 把 deb 依赖解到 `~/chrome-libs/root`，
> 验证启动器会自动注入 `LD_LIBRARY_PATH`；有 root 的机器可直接
> `npx playwright install --with-deps chromium`。

---

## 1. 样式独立交付模型

```text
/workspace/delivery/
├── releases/
│   ├── feedback/
│   │   ├── 1.0.0/{feedback.css,manifest.json}     # 反馈台基线（与原 desk.css 一致）
│   │   └── 1.1.0/{feedback.css,manifest.json}     # 公共字号列车 common-font-18：16→18px
│   └── contract/
│       ├── 1.0.0/{contract.css,manifest.json}    # 旧布局 contract-layout-1：[取消] 左 / [提交确认] 右
│       ├── 1.1.0/{contract.css,manifest.json}      # 同一旧布局 + 公共字号 18px
│       └── 2.0.0/{contract.css,manifest.json}    # 新布局 contract-layout-2：两按钮视觉位置互换
├── tokens/common-font/{1.0.0,1.1.0}/tokens.css   # 公共字号令牌（latest-only 保留策略）
└── state.json                                     # 运行态：发布指针/历史、草稿、受理、日志、核销、故障
```

- **不可变版本包**：每个版本是独立目录，CSS 经
  `GET /api/delivery/assets/{channel}/{version}/{css}` 以 `immutable` 缓存提供；
  回滚只是移动渠道活跃指针，旧包永远可寻址（回滚安全）。
- **渠道独立指针与历史**：`state.registry.channels.feedback|contract` 各自保存
  `active / previous / history`。发布反馈台不会触碰合同指针，反之亦然
  （验证场景 1 断言“两个渠道发布互不影响”）。
- **清单即布局契约**：每个 `manifest.json` 声明 `layoutVersion`、`fontBasePx`、
  `requiredSelectors`、`fields`、`focusOrder`、动作钩子 `actions[].hook/label/visualOrder`
  与 `actionOrder`。兼容检查 `GET /api/delivery/compat/check?channel=&from=&to=`
  逐项核对，输出三档结论：
  - `compatible`：字段/焦点/钩子/顺序均不变（如字号更新 1.0.0→1.1.0）；
  - `layout-changed`：字段契约不变但动作顺序/布局版本变化（如 contract 1.0.0→2.0.0），
    发布接口默认 **409 `LAYOUT_CHANGE_CONFIRM_REQUIRED`**，须带 `confirmLayoutChange:true`
    或在发布席勾选确认；
  - `incompatible`：字段/焦点/必需钩子被移除，默认拒绝发布。
- **公共字号更新的“只剩一个可服务版本”**：公共字号以列车 `common-font-18`
  同时发布到 feedback@1.1.0 与 contract@1.1.0（两个包各自快照字号令牌，
  因此入口页面运行时**只请求本渠道 CSS**）。共享令牌渠道采用 `latest-only`：
  激活 1.1.0 后 `tokens/common-font/1.0.0` 对令牌服务返回 **410 TOKEN_RETIRED**，
  仅 1.1.0 可服务（场景 2 断言）。已打开的旧窗口继续使用浏览器内已加载的样式，
  不受令牌下线影响。

### 网络隔离（390×844 与 1280×800 实测）

验证脚本对每个页面采集全部请求并过滤 CSS：

| 操作 | 视口 | CSS 请求 | 结论 |
| --- | --- | --- | --- |
| 直开 `/feedback/`（种子态） | 390 / 1280 | 仅 `assets/feedback/1.0.0/feedback.css` | 无合同样式 |
| 反馈台点头部“合同列表”切到 `/contracts/` | 390 | 切换后仅 `assets/contract/1.0.0/contract.css` | 不取反馈样式 |
| 直开 `/contracts/` | 1280 | 仅 `assets/contract/1.0.0/contract.css` | 无反馈样式 |
| 发布 feedback@1.1.0 + contract@2.0.0 后直开 | 390 / 1280 | 各自只取 `feedback/1.1.0`（18px）/ `contract/2.0.0`（layout-2） | 跨渠道零请求 |
| 打开既有 `/desk/` | 390 | 本地 `desk.css` 兜底 + 切换到 `feedback/1.1.0` 包 | 全部属反馈渠道 |

---

## 2. 新旧发布切换的真实视口核对（场景 2）

- 在 390×844 与 1280×800 下分别测量 `[data-action="cancel"]` 与
  `[data-action="submit-confirm"]` 的 `getBoundingClientRect()`、中心点
  `document.elementFromPoint` 命中目标、`order` 与计算字号。
- 旧布局 1.0.0：视觉顺序 `[cancel, submit-confirm]`（取消在左、提交确认在右）；
  新布局 2.0.0：顺序互换为 `[submit-confirm, cancel]`；两按钮中心 X 位移方向相反、
  幅度均 >20px；中心点命中的 `data-action` 与按钮自身一致，按钮高度 ≥44px。
- 页内切换样式并用 `PerformanceObserver(layout-shift)` 记录 CLS（均为正），
  同时记录两版本按钮 rect 位移；回滚 1.0.0 后顺序与坐标恢复。
- **点击目标核对**：在新布局用 `page.mouse.click(提交确认视觉中心坐标)`，
  请求确实落到 `/submit` 并被版本门以 `403 LAYOUT_VERSION_NOT_AUTHORIZED`
  拒绝（甲持 layout-1 许可、窗口为 layout-2），且未产生受理记录；
  旧窗点击“取消”弹出 `#cancel-dialog`，证明换位后命中的仍是正确逻辑目标。
- **不丢在办字段**：甲按自定义焦点顺序
  `contractName → signDate → signatories → manager → amount → notes`
  填写并自动保存（字段值 + `focusTrail` + `lastFocused=notes` 落库）；
  切换 2.0.0 重载后六个字段值全部恢复、焦点回到 `notes`；回滚 1.0.0 重载后依旧完整。

发布动作同时在**发布席控制台 UI** 完成：勾选“已确认布局换位与签权迁移策略”→
点“发布 2.0.0（布局变）”→ 控制台显示成功与兼容判定，活跃徽章变为 2.0.0。

---

## 3. 合同登记服务：按“实际获准的草稿版本”受理

后端 `app/delivery/engine.py` 实现状态机；API 前缀 `/api/delivery`。

### 草稿与许可

- 草稿保存 `fields`（六个合同字段）、`focusOrder`（契约序列）、`focusTrail`
  （实际焦点顺序）、`lastFocused`、`pinnedStyle`（甲旧窗锁定的版本/布局）、
  `grants`（一次性确认许可）、`authority`（当前获准签权端）、`handovers`、
  `migration`、`registrationId`、`closeAttempts`、`submissions`。
- 甲在旧窗新建草稿时，服务端签发绑定 `contract-layout-1`（contract@1.0.0）的
  一次许可 `G-0001`。

### 两条分支（场景 3 全链路 UI + API 验证）

**分支 A：保留甲的原签权。** 乙在 1280 新窗（2.0.0/layout-2）打开同一草稿，
横幅明确显示“仍可继续提交的是甲（contract-layout-1，G-0001）”；
乙点击“向甲发起交接（保留甲的原签权）”只生成 `mode=request/status=requested`
交接记录，权威与许可不变。乙点提交 → 服务端 `403 NO_CONFIRM_GRANT`（乙无许可），
无受理；甲的 390 旧窗（仍加载 1.0.0）点提交 → `200`，受理
`REG-<日期>-0001`，签收人**甲**、布局 **contract-layout-1**、样式 **1.0.0**；
操作日志回读一致。

**分支 B：甲窗升级、乙按新版接手。** 乙点“升级到新布局并接手”
（`/takeover`）：服务端把甲所有有效旧布局许可置 `revoked`
（原因 `upgrade-takeover:contract-layout-2`），`authority=null`，
写入 `migration{fromLayout:layout-1,toLayout:layout-2,...}`。
乙未核对字段就提交 → `403 NO_CONFIRM_GRANT`（界面提示先核对），旧签不得写入；
乙逐项勾选 6 个迁入字段并点“完成核对”→ 服务端签发绑定 layout-2 的新许可
`G-0002`，权威切到乙。乙提交 → 受理，签收人**乙**、布局 **contract-layout-2**、
样式 **2.0.0**；日志一致。甲的旧窗点“刷新草稿状态”后，登记卡显示
`REG-…` 与签收人乙，提交按钮永久禁用，横幅明示“原提交资格不恢复”。

### 受理决策规则（`submit_registration`）

1. 草稿已有受理记录 → 一律 `409 DRAFT_ALREADY_ACCEPTED` 并带回原受理单
   （幂等：旧窗重复提交、重试、结案后再提交都不会产生第二单）。
2. 必填字段缺失 → `422 FIELDS_MISSING`。
3. 校验出示许可：存在、属于该 actor、状态 `valid`（`revoked/used` 分别拒绝）、
   且正是草稿当前 `authority.grantId`。
4. **许可的 `layoutVersion` 必须等于本次提交实际使用的布局版本**，
   否则 `403 LAYOUT_VERSION_NOT_AUTHORIZED`（这就是“用实际获准的草稿版本决定是否受理”）。
5. 通过后写不可变 `Registration`（编号 `REG-YYYYMMDD-####`、回执号、字段快照、
   签收人、布局/样式版本、时间），许可置 `used`，并追加仅追加的操作日志
   （`registration_accepted`，含签收人与布局版本）。

---

## 4. 响应丢失、回退回读与核销（场景 4、5）

故障注入分两类，均有明确证据：

- **已到达服务但成功响应丢失（变体 A / C1 / C2）**：Playwright 路由
  `route.fetch()` 让请求真实到达 uvicorn 并完成受理，随后 `route.abort()`
  丢弃浏览器侧响应；合同工作台进入 `submit-unknown`“提交后失去响应、结果未知”
  告警，字段与核对状态全部保留。
- **第一次提交根本没到登记服务（变体 B）**：路由直接 `route.abort()`，
  服务端无受理、无日志。
- **操作日志延迟**：`POST /api/delivery/drill/faults {delayLog:true}` 后，
  受理即时写入登记详情，日志进入 `pendingLogs`，`GET /logs` 不可见；
  `POST /api/delivery/drill/release-logs` 才追加投递。

### 场景 4 的两次结果分别回读

| 变体 | 登记详情（`/registrations/by-draft`、`/registrations/{id}`） | 操作日志（`/logs`） | 回退旧样式后界面 |
| --- | --- | --- | --- |
| A 响应丢失但已到达 | 读到第一次受理编号 `REG-…`，签收人乙、layout-2，回执不可变 | 1 条日志，签收人乙/layout-2/同编号 | 旧样式窗点“查回受理编号”显示同一编号；甲旧窗再提交被 409 拦截，卡片显示乙已完成、按钮禁用 |
| B 请求未到达 | `registration=null` | 0 条（含 pending 0） | 回退 1.0.0 打开草稿仍显示“待提交”，六个字段值与乙的 6 项核对勾选全部保留，草稿状态 `ready` |

### 场景 5：发布席回退确认页核销的两条路径

- **C1 凭回执先核销**：乙受理已在登记详情、日志延迟 1 条。发布席
  `/release/?draft=…` 先看到回执编号与“延迟中 1 条”；点“凭登记详情回执先核销”
  → 生成 `W-0001 confirmed / basis=receipt`。随后释放延迟日志并刷新，
  页面出现“日志到达后的核对（仅核对，不改回执）：一致 ✓”
  （回执 乙/layout-2 ＝ 日志 乙/layout-2）；核销依据与已确认提交人不变。
- **C2 保留待核，等实际受理人**：点“保留回退确认 · 待日志核受理人”
  → `W-… pending_verification / basis=awaiting_log`。
  - 日志尚未出现时，在核销台点“尝试结案” → `409 CASE_CLOSE_BLOCKED`，
    告警指回已受理编号且明确“未产生新的登记”；
  - 同时甲的 390 旧窗点“提交确认”试图重新发起 → `409 DRAFT_ALREADY_ACCEPTED`，
    服务端始终只有 1 条受理、可见日志仍为 0；甲窗显示乙已完成且按钮禁用；
  - 释放延迟日志后，日志行回读实际受理人乙/layout-2；点“日志已到 · 核对受理人后核销”
    → 核销单 `confirmed / basis=log`，`logCrossCheck.matched=true`。
- **不可变性复验**：最终登记详情提交人始终为乙；日志仅 1 条；
  `POST /api/delivery/logs` 无此写端点（404/405），后到日志不可能改写已确认提交人。

---

## 5. “哪一端负责原来的填表状态”——责任归属（题目要求明示）

系统同时支持题目给出的两种安全策略，且界面与服务端都明确当前责任端：

1. **保留原旧窗口（默认/分支 A 与变体 A 的甲窗）**：
   - 旧窗口继续使用发布时已加载的 `contract@1.0.0 / layout-1` CSS
     （样式包不可变、资源可长期寻址），浏览器内表单状态、焦点序列、
     甲的一次确认许可仍属于**甲的旧窗口/甲这一端**；
   - 在登记完成前，该端对自己的在办字段状态负责，服务端按其获准的
     layout-1 许可受理；新版发布与其他入口的切换不影响该窗口。
   - 若该草稿已由接手端受理（如变体 A/C），甲旧窗只承担“查看/被拦截”，
     不再拥有提交资格。
2. **接管未提交窗口到兼容/新样式（分支 B、变体 B、C1/C2 的乙窗）**：
   - 交接采用显式 `takeover`：旧许可立即作废，草稿迁移到新布局契约；
     **填表状态的责任从甲端转移到乙端**，但迁移不是静默覆盖——
     六个字段值与焦点序列原样迁入，乙必须逐项核对并领取绑定新布局的许可后才能提交；
   - 迁移后甲旧窗的提交写入在服务端被拒绝（旧许可 revoked / 或已受理幂等拦截），
     避免两端同时持有有效签权；
   - 纯字号更新（1.0.0→1.1.0）判定 `compatible`，不改变动作顺序与焦点序列，
     因此旧窗也可直接继续，无需迁移；布局换位（→2.0.0）判定 `layout-changed`，
     必须二选一：保留旧窗完成，或走迁移核对。

发布席/登记员在合同工作台顶部的 `#authority-banner` 与发布席草稿队列中
随时可见“当前可继续提交的是哪一端、哪个布局版本、哪张许可”，
满足“两个入口需要不同样式版本发生冲突时，已在办理的登记人员仍须知道哪端可以继续提交”。

---

## 6. 与既有工程的关系

- 后端新增 `backend/app/delivery/`（`engine.py` 状态机、`router.py` API、
  `web/` 三个静态入口与共享脚本），在 `backend/app/main.py` 中
  **先于 `/api/{module}` 动态路由**注册 `/api/delivery` 与 `/api/triage`
  （顺带把 `app/triage_feature.py` 中已存在但未挂载的反馈分拣路由接入），
  并挂载 `/desk`（既有 `frontend/public/desk`）与交付台静态站 `/`。
- 既有 18 个业务模块、Vue 工作台（`frontend/`，`npm run dev` → `:5173/contract`）
  与原接口全部保留；交付台是同一 FastAPI 进程内的新增能力面，不修改既有业务服务。
- 既有静态反馈台 `frontend/public/desk/index.html` 增加 `style-loader.js`：
  启动时读取 `/api/delivery/channels/feedback` 并把本地 `desk.css` 链接
  切换为活跃版本包；交付服务不可用时回退本地 `desk.css`。
- 验证套件在 `verification/`（Playwright 1.49.1，无额外服务依赖）：
  `run.mjs` 自动以独立 `DELIVERY_HOME` 同资产目录起 `:8011` 后端，
  五个场景共 **90 项断言全部通过**（18 + 23 + 15 + 17 + 17）、31 张截图，
  报告含每条断言、服务端回读证据与截图索引。

## 7. 复现实验结果

最终一次全量运行（`bash scripts/verify.sh` / `node run.mjs`）：
**断言 90 通过 / 0 失败，进程退出码 0**；31 张截图全部生成；
机器可读报告 `verification/reports/verification-report.json`，
人读报告 `verification/reports/verification-report.md`，
控制台流 `verification/reports/run-console.log`，后端日志 `verification/reports/server.log`。

五个场景的断言分布：

| 场景 | 断言数 | 覆盖 |
| --- | --- | --- |
| 01 视口直开与渠道样式隔离 | 18 | 390/1280 直开隔离、切换、独立发布/回滚、兼容门、`/desk/` 接入 |
| 02 发布回滚·几何/点击/偏移/字段 | 23 | 双视口顺序互换、命中、CLS/位移、坐标点击版本门、字段焦点恢复、`[hidden]` 回归、令牌 410 |
| 03 甲乙签权分支 | 15 | 保留原签权（乙仅交接/被拒、甲按 layout-1 受理）；升级接手（旧许可作废、核对后乙获 layout-2 受理、甲旧窗见完成） |
| 04 响应丢失两变体 | 17 | 已到达应答丢失 vs 未到达；详情/日志分别回读；回退旧样式查回编号；甲重复提交 409；未到达时待提交且字段不丢 |
| 05 回退确认核销两路径 | 17 | 回执先核销+日志后核对；待核+日志缺席时结案/旧窗双拦截；日志后核销；提交人不可变、无日志写端点 |

关键业务编号以当次报告 `evidence` 段为准（每次 `reset` 后序号从
`D-0001 / G-0001 / R-0001 / REG-YYYYMMDD-0001 / L-0001 / W-0001` 重新计数）。
最近一次运行的典型链路编号为 `REG-20261208-0001`（乙，contract-layout-2），
核销单 `W-0001` 分别在 C1（receipt）与 C2（log，crossCheck 一致）中验证。

常用调试：

```bash
# 只看控制台断言流
grep -E 'PASS|FAIL|=====' verification/reports/run-console.log
# 查看后端请求日志
tail -f verification/reports/server.log
# 手工驱动发布 CLI（先 bash scripts/serve-delivery.sh）
bash scripts/style-release.sh compat contract 1.0.0 2.0.0
bash scripts/style-release.sh publish contract 2.0.0 --confirm-layout
bash scripts/style-release.sh rollback contract 1.0.0
```
