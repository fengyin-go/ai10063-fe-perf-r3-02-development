# 样式独立交付与合同登记交接 —— 真实视口验证报告

- 开始：2026-12-08T22:09:58.502Z
- 结束：2026-12-08T22:10:14.852Z
- 断言：**90 通过 / 0 失败 / 共 90**
- 视口：390×844（移动）与 1280×800（桌面），Chromium 131.0.6778.33

## 01 视口直开与渠道样式隔离
- ✅ **390 反馈台直开：样式数据集为 feedback@1.0.0/layout-1/16px**
- ✅ **390 反馈台直开：仅请求 1 个 CSS 资源且为 feedback 渠道包**
- ✅ **390 反馈台直开：未请求合同渠道专属样式**
- ✅ **390 反馈台 CSS 响应均为 200**
- ✅ **390 切换到合同列表：加载 contract@1.0.0/layout-1**
- ✅ **390 切换后：只请求合同渠道样式，不取反馈台样式**
- ✅ **1280 反馈台直开：仅 feedback@1.0.0 样式**
- ✅ **1280 合同列表直开：仅 contract@1.0.0 样式且无反馈样式**
- ✅ **发布 feedback@1.1.0 成功，兼容判定 compatible（纯字号）**
- ✅ **合同 2.0.0 布局换位发布先被兼容门拦截并要求确认**
- ✅ **确认后发布 contract@2.0.0 成功，兼容判定 layout-changed**
- ✅ **两个渠道发布互不影响：反馈 active=1.1.0，合同 active=2.0.0**
- ✅ **发布后 390 反馈台取 feedback@1.1.0（18px 公共字号）且无合同样式**
- ✅ **发布后 1280 合同列表取 contract@2.0.0/layout-2 且无反馈样式**
- ✅ **既有 /desk/ 反馈台经 style-loader 切到 feedback@1.1.0 版本包**
- ✅ **/desk/ 全部 CSS 请求均属反馈台（本地 desk.css 兜底或 feedback 包），无合同样式**
- ✅ **两个渠道可分别回滚到 1.0.0，互不影响**
- ✅ **场景「01 视口直开与渠道样式隔离」执行完成无未捕获异常**
- 截图：[`01-feedback-direct-390.png`](./screenshots/01-feedback-direct-390.png) · [`02-contracts-switch-390.png`](./screenshots/02-contracts-switch-390.png) · [`03-feedback-direct-1280.png`](./screenshots/03-feedback-direct-1280.png) · [`04-contracts-direct-1280.png`](./screenshots/04-contracts-direct-1280.png) · [`05-feedback-v110-font18-390.png`](./screenshots/05-feedback-v110-font18-390.png) · [`06-contracts-v200-swapped-1280.png`](./screenshots/06-contracts-v200-swapped-1280.png) · [`07-legacy-desk-delivery-390.png`](./screenshots/07-legacy-desk-delivery-390.png)

## 02 独立发布回滚·几何/点击/偏移/字段保留
- ✅ **草稿字段已全部保存到登记服务**
- ✅ **焦点序列按填写顺序保存，最后焦点为 notes**
- ✅ **390 旧布局 1.0.0：视觉顺序为 [取消, 提交确认]，两按钮中心点均命中自身**
- ✅ **390 旧布局按钮为足够大的真实点击目标（≥44px 高）**
- ✅ **发布席 UI 完成 contract 2.0.0 发布，活跃指针=2.0.0/layout-2**
- ✅ **390 切到新布局后六个字段值全部恢复（不丢在办字段）**
- ✅ **390 切版重载后恢复最后焦点字段 notes**
- ✅ **390 新布局 2.0.0：视觉顺序互换为 [提交确认, 取消]，中心点命中正确**
- ✅ **390 新布局页面只请求 contract/2.0.0 样式，无 feedback 样式**
- ✅ **甲视角下乙专属交接/接手按钮被 [hidden] 正确隐藏（CSS 不覆盖 hidden）**
- ✅ **390 页内回切 1.0.0：顺序恢复 [取消, 提交确认]**
- ✅ **布局换位产生可测量的点击目标位移（两按钮中心 X 互换）**
- ✅ **样式切换期间 CLS 被记录且为正（布局偏移可观测）**
- ✅ **390 坐标点击新布局“提交确认”中心：请求确实到达 submit 且被版本门以 layout 不一致拒绝（未受理）**
- ✅ **探测性错版点击未产生任何受理记录**
- ✅ **390 旧窗点击取消按钮：打开取消确认弹窗（点击目标核对正确）**
- ✅ **1280 新布局：顺序 [提交确认, 取消] 且中心点命中正确**
- ✅ **1280 新布局 CSS 请求仅 contract/2.0.0**
- ✅ **合同渠道回滚到 1.0.0（layout-1）**
- ✅ **1280 回滚后：顺序恢复 [取消, 提交确认] 且命中正确**
- ✅ **1280 回滚重载后在办字段仍完整**
- ✅ **公共字号令牌切换后旧版 1.0.0 返回 410（只剩 1.1.0 可服务），新版 200**
- ✅ **场景「02 独立发布回滚·几何/点击/偏移/字段保留」执行完成无未捕获异常**
- 截图：[`08-geo-draft-v1-390.png`](./screenshots/08-geo-draft-v1-390.png) · [`09-release-console-publish-2.png`](./screenshots/09-release-console-publish-2.png) · [`10-geo-v2-swapped-390.png`](./screenshots/10-geo-v2-swapped-390.png) · [`11-geo-v2-coordinate-submit-gate-390.png`](./screenshots/11-geo-v2-coordinate-submit-gate-390.png) · [`12-cancel-dialog-hit-390.png`](./screenshots/12-cancel-dialog-hit-390.png) · [`13-geo-v2-swapped-1280.png`](./screenshots/13-geo-v2-swapped-1280.png) · [`14-geo-v1-after-rollback-1280.png`](./screenshots/14-geo-v1-after-rollback-1280.png)

## 03 甲乙签权分支（保留原签权 / 升级接手）
- ✅ **分支A：甲在 390 旧窗创建草稿并保存字段/焦点**
- ✅ **分支A：乙的 1280 新窗加载 layout-2，横幅明确指出仍可提交的是甲（layout-1）**
- ✅ **分支A：乙发起交接后，权威仍是甲的 G-0001/layout-1 有效许可，交接仅为 request**
- ✅ **分支A：乙在新窗点击提交，服务端 403 拒绝（NO_CONFIRM_GRANT），乙不能代签**
- ✅ **分支A：乙被拒后草稿仍无受理记录**
- ✅ **分支A：甲的旧布局窗口提交成功（200），受理签收人=甲、布局=contract-layout-1、样式=1.0.0**
- ✅ **分支A：操作日志回读签收人=甲、布局版本=layout-1**
- ✅ **分支B：乙接手后甲的旧布局许可 G-0001 立即作废（revoked），权威清空，迁移目标 layout-2**
- ✅ **分支B：乙未核对迁入字段即提交，服务端 403（NO_CONFIRM_GRANT/待核对），旧签不得写入**
- ✅ **分支B：核对前无受理记录**
- ✅ **分支B：乙核对全部迁入字段后获 G-0002，绑定 layout-2，权威切换为乙**
- ✅ **分支B：乙按新布局提交受理成功，签收人=乙、layout-2、样式=2.0.0**
- ✅ **分支B：操作日志回读签收人=乙、布局=layout-2**
- ✅ **分支B：甲的旧窗刷新后查到该单已由乙完成，且甲的提交按钮永久禁用（资格不恢复）**
- ✅ **场景「03 甲乙签权分支（保留原签权 / 升级接手）」执行完成无未捕获异常**
- 截图：[`15-branchA-yi-banner-authority-1280.png`](./screenshots/15-branchA-yi-banner-authority-1280.png) · [`16-branchA-yi-submit-rejected-1280.png`](./screenshots/16-branchA-yi-submit-rejected-1280.png) · [`17-branchA-jia-accepted-oldlayout-390.png`](./screenshots/17-branchA-jia-accepted-oldlayout-390.png) · [`18-branchB-takeover-migration-pending-1280.png`](./screenshots/18-branchB-takeover-migration-pending-1280.png) · [`19-branchB-verified-yi-grant-1280.png`](./screenshots/19-branchB-verified-yi-grant-1280.png) · [`20-branchB-jia-oldwindow-sees-yi-390.png`](./screenshots/20-branchB-jia-oldwindow-sees-yi-390.png)

## 04 响应丢失两变体与回退回读
- ✅ **A：乙提交后失去响应，界面进入“结果未知”并保留字段（不假装成功/失败）**
- ✅ **A：登记详情回读到第一次受理编号，签收人=乙、布局=layout-2（请求确实到达）**
- ✅ **A：按受理 ID 回读详情一致（不可变回执）**
- ✅ **A：操作日志回读签收人及布局版本与详情一致**
- ✅ **A：网络丢失只发生一次提交，服务端仅有 1 条受理**
- ✅ **A：合同渠道回退到旧布局 1.0.0**
- ✅ **A：回退后打开的草稿窗口加载 contract@1.0.0/layout-1，且 CSS 仅合同渠道**
- ✅ **A：旧样式界面查回的第一次受理编号与登记详情一致**
- ✅ **A：甲旧窗再次提交被服务端 409 DRAFT_ALREADY_ACCEPTED 拦截，未产生第二单**
- ✅ **A：甲的旧窗看到该单已由乙完成，且提交按钮禁用、资格不恢复**
- ✅ **B：请求在浏览器网络层被中止（未到达服务），界面同样进入结果未知且字段保留**
- ✅ **B：登记详情无受理回执、操作日志无受理记录（提交确实未到服务）**
- ✅ **B：回退旧样式后乙已核对的字段值全部保留（不丢在办字段）**
- ✅ **B：乙的迁移核对状态（6 项已核对）随草稿保留**
- ✅ **B：回退后登记页继续显示“待提交/无受理记录”，不编造受理编号**
- ✅ **B：服务端草稿仍为 ready（已核对、待提交），字段与核对清单完好**
- ✅ **场景「04 响应丢失两变体与回退回读」执行完成无未捕获异常**
- 截图：[`21-drillA-yi-response-lost-1280.png`](./screenshots/21-drillA-yi-response-lost-1280.png) · [`22-drillA-rollback-oldstyle-lookup-regno-390.png`](./screenshots/22-drillA-rollback-oldstyle-lookup-regno-390.png) · [`23-drillA-jia-oldwindow-sees-yi-done-390.png`](./screenshots/23-drillA-jia-oldwindow-sees-yi-done-390.png) · [`24-drillB-submit-never-reached-1280.png`](./screenshots/24-drillB-submit-never-reached-1280.png) · [`25-drillB-rollback-pending-fields-kept-390.png`](./screenshots/25-drillB-rollback-pending-fields-kept-390.png)

## 05 回退确认核销两路径与日志延迟
- ✅ **C1：乙的确认已入登记详情（回执可读），操作日志延迟（可见 0 / 待投递 1）**
- ✅ **C1：回退确认页展示登记详情回执编号与延迟日志计数**
- ✅ **C1：发布席凭登记回执核销成功（W-0001 / confirmed / basis=receipt）**
- ✅ **C1：释放延迟日志 1 条**
- ✅ **C1：日志到达后在核销页仅作核对，回执与日志签收人/布局一致**
- ✅ **C1：日志到达不改变回执核销依据与已确认提交人（仍为乙）**
- ✅ **C2：同样具备已入详情的受理与 1 条延迟日志**
- ✅ **C2：回退确认保留待核（pending_verification / awaiting_log）**
- ✅ **C2：日志未出现时在回退确认页尝试结案被阻止（CASE_CLOSE_BLOCKED），并指回已受理编号**
- ✅ **C2：甲旧窗在日志缺席时重新提交被 409 拦截，服务端仍只有 1 条受理、可见日志仍为 0**
- ✅ **C2：甲旧窗界面显示乙已完成且提交按钮禁用**
- ✅ **C2：延迟日志在后于回退/结案尝试之后投递**
- ✅ **C2：日志回读实际受理人=乙、布局=layout-2，与登记详情一致**
- ✅ **C2：凭后到日志核对受理人后核销成功，crossCheck.matched=true**
- ✅ **C2：登记详情提交人始终为乙（后到日志不改变已确认提交人），日志仅追加 1 条**
- ✅ **C2：服务未提供日志写入/篡改端点（POST /logs 为 404/405）**
- ✅ **场景「05 回退确认核销两路径与日志延迟」执行完成无未捕获异常**
- 截图：[`26-c1-rollback-page-receipt-before-log-1280.png`](./screenshots/26-c1-rollback-page-receipt-before-log-1280.png) · [`27-c1-log-arrives-crosscheck-only-1280.png`](./screenshots/27-c1-log-arrives-crosscheck-only-1280.png) · [`28-c2-close-blocked-on-release-page-1280.png`](./screenshots/28-c2-close-blocked-on-release-page-1280.png) · [`29-c2-jia-oldwindow-reinitiate-blocked-390.png`](./screenshots/29-c2-jia-oldwindow-reinitiate-blocked-390.png) · [`30-c2-log-arrived-confirm-writeoff-ready-1280.png`](./screenshots/30-c2-log-arrived-confirm-writeoff-ready-1280.png) · [`31-c2-writeoff-confirmed-by-log-1280.png`](./screenshots/31-c2-writeoff-confirmed-by-log-1280.png)

## 关键证据（服务端回读）
```json
{
  "scenario1_cssIsolation": {
    "feedback390Direct": [
      "http://127.0.0.1:8011/api/delivery/assets/feedback/1.0.0/feedback.css?build=1.0.0"
    ],
    "contracts390AfterSwitch": [
      "http://127.0.0.1:8011/api/delivery/assets/contract/1.0.0/contract.css?build=1.0.0"
    ],
    "feedback1280Direct": [
      "http://127.0.0.1:8011/api/delivery/assets/feedback/1.0.0/feedback.css?build=1.0.0"
    ],
    "contracts1280Direct": [
      "http://127.0.0.1:8011/api/delivery/assets/contract/1.0.0/contract.css?build=1.0.0"
    ],
    "feedbackAfterPublish": [
      "http://127.0.0.1:8011/api/delivery/assets/feedback/1.1.0/feedback.css?build=1.1.0"
    ],
    "contractAfterPublish": [
      "http://127.0.0.1:8011/api/delivery/assets/contract/2.0.0/contract.css?build=2.0.0"
    ],
    "legacyDesk": [
      "http://127.0.0.1:8011/desk/desk.css",
      "http://127.0.0.1:8011/api/delivery/assets/feedback/1.1.0/feedback.css?build=1.1.0"
    ]
  },
  "scenario2_geometry": {
    "viewport390": {
      "v1": {
        "cancel": {
          "rect": {
            "x": 29,
            "y": 663,
            "width": 145,
            "height": 44
          },
          "center": {
            "x": 102,
            "y": 685
          },
          "hitAction": "cancel",
          "hitMatches": true,
          "order": "0",
          "disabled": false,
          "visible": true
        },
        "submit-confirm": {
          "rect": {
            "x": 186,
            "y": 663,
            "width": 175,
            "height": 44
          },
          "center": {
            "x": 274,
            "y": 685
          },
          "hitAction": "submit-confirm",
          "hitMatches": true,
          "order": "1",
          "disabled": false,
          "visible": true
        },
        "viewport": {
          "width": 390,
          "height": 844
        },
        "fontBasePx": "16px",
        "visualOrder": [
          "cancel",
          "submit-confirm"
        ],
        "swappedRelativeToOld": false,
        "buttonCenterDeltaX": 172
      },
      "v2": {
        "cancel": {
          "rect": {
            "x": 216,
            "y": 663,
            "width": 145,
            "height": 44
          },
          "center": {
            "x": 289,
            "y": 685
          },
          "hitAction": "cancel",
          "hitMatches": true,
          "order": "1",
          "disabled": false,
          "visible": true
        },
        "submit-confirm": {
          "rect": {
            "x": 29,
            "y": 663,
            "width": 175,
            "height": 44
          },
          "center": {
            "x": 117,
            "y": 685
          },
          "hitAction": "submit-confirm",
          "hitMatches": true,
          "order": "0",
          "disabled": false,
          "visible": true
        },
        "viewport": {
          "width": 390,
          "height": 844
        },
        "fontBasePx": "18px",
        "visualOrder": [
          "submit-confirm",
          "cancel"
        ],
        "swappedRelativeToOld": true,
        "buttonCenterDeltaX": -172
      },
      "shift": {
        "cancelDeltaX": 187,
        "submitDeltaX": -157,
        "cancelRectV1": {
          "x": 29,
          "y": 663,
          "width": 145,
          "height": 44
        },
        "cancelRectV2": {
          "x": 216,
          "y": 663,
          "width": 145,
          "height": 44
        },
        "submitRectV1": {
          "x": 186,
          "y": 663,
          "width": 175,
          "height": 44
        },
        "submitRectV2": {
          "x": 29,
          "y": 663,
          "width": 175,
          "height": 44
        },
        "clsSwitchToV1": {
          "count": 2,
          "cls": 1.2216,
          "entries": [
            {
              "value": 1,
              "sources": [
                {
                  "node": "BODY"
                }
              ]
            },
            {
              "value": 0.22156398104265404,
              "sources": [
                {
                  "node": "MAIN"
                }
              ]
            }
          ]
        },
        "clsSwitchToV2": {
          "count": 1,
          "cls": 0.2216,
          "entries": [
            {
              "value": 0.22156398104265404,
              "sources": [
                {
                  "node": "MAIN"
                }
              ]
            }
          ]
        }
      }
    },
    "viewport1280": {
      "v2": {
        "cancel": {
          "rect": {
            "x": 1177,
            "y": 480,
            "width": 64,
            "height": 44
          },
          "center": {
            "x": 1209,
            "y": 502
          },
          "hitAction": "cancel",
          "hitMatches": true,
          "order": "1",
          "disabled": false,
          "visible": true
        },
        "submit-confirm": {
          "rect": {
            "x": 457,
            "y": 480,
            "width": 94,
            "height": 44
          },
          "center": {
            "x": 504,
            "y": 502
          },
          "hitAction": "submit-confirm",
          "hitMatches": true,
          "order": "0",
          "disabled": false,
          "visible": true
        },
        "viewport": {
          "width": 1280,
          "height": 800
        },
        "fontBasePx": "18px",
        "visualOrder": [
          "submit-confirm",
          "cancel"
        ],
        "swappedRelativeToOld": true,
        "buttonCenterDeltaX": -705
      },
      "v1AfterRollback": {
        "cancel": {
          "rect": {
            "x": 457,
            "y": 476,
            "width": 64,
            "height": 44
          },
          "center": {
            "x": 489,
            "y": 498
          },
          "hitAction": "cancel",
          "hitMatches": true,
          "order": "0",
          "disabled": false,
          "visible": true
        },
        "submit-confirm": {
          "rect": {
            "x": 1147,
            "y": 476,
            "width": 94,
            "height": 44
          },
          "center": {
            "x": 1194,
            "y": 498
          },
          "hitAction": "submit-confirm",
          "hitMatches": true,
          "order": "1",
          "disabled": false,
          "visible": true
        },
        "viewport": {
          "width": 1280,
          "height": 800
        },
        "fontBasePx": "16px",
        "visualOrder": [
          "cancel",
          "submit-confirm"
        ],
        "swappedRelativeToOld": false,
        "buttonCenterDeltaX": 705
      }
    },
    "focusTrail": [
      "contractName",
      "signDate",
      "signatories",
      "manager",
      "amount",
      "notes"
    ],
    "token": {
      "oldStatus": 410,
      "newStatus": 200
    }
  },
  "branchA_keepAuthority": {
    "draftId": "D-0001",
    "yiReject": {
      "status": 403,
      "code": "NO_CONFIRM_GRANT"
    },
    "registration": {
      "id": "R-0001",
      "regNo": "REG-20261208-0001",
      "draftId": "D-0001",
      "actor": "jia",
      "signer": "甲",
      "actorLabel": "业务登记员 · 甲（旧布局窗口）",
      "layoutVersion": "contract-layout-1",
      "styleVersion": "1.0.0",
      "fields": {
        "contractName": "签权分支A · 甲保留原签权合同",
        "signatories": "甲登记员 / 合作方A",
        "signDate": "2026-12-08",
        "amount": "320000",
        "manager": "甲",
        "notes": "分支A"
      },
      "grantId": "G-0001",
      "acceptedAt": "2026-12-08T22:10:06",
      "status": "accepted",
      "receipt": {
        "receiptId": "RC-0001",
        "regNo": "REG-20261208-0001",
        "acceptedAt": "2026-12-08T22:10:06",
        "immutable": true
      }
    },
    "logs": [
      {
        "id": "L-0001",
        "draftId": "D-0001",
        "at": "2026-12-08T22:10:06",
        "action": "registration_accepted",
        "actor": "jia",
        "signer": "甲",
        "layoutVersion": "contract-layout-1",
        "styleVersion": "1.0.0",
        "regNo": "REG-20261208-0001",
        "detail": "甲 按 contract-layout-1（1.0.0）提交确认，合同登记服务受理 REG-20261208-0001"
      }
    ]
  },
  "branchB_upgradeTakeover": {
    "draftId": "D-0001",
    "oldGrantRevoked": "G-0001",
    "earlyReject": {
      "status": 403,
      "code": "NO_CONFIRM_GRANT"
    },
    "registration": {
      "id": "R-0001",
      "regNo": "REG-20261208-0001",
      "draftId": "D-0001",
      "actor": "yi",
      "signer": "乙",
      "actorLabel": "接手登记员 · 乙（新布局窗口）",
      "layoutVersion": "contract-layout-2",
      "styleVersion": "2.0.0",
      "fields": {
        "contractName": "签权分支B · 乙升级接手合同",
        "signatories": "甲登记员 / 乙接手登记员",
        "signDate": "2026-12-08",
        "amount": "640000",
        "manager": "甲→乙",
        "notes": "分支B"
      },
      "grantId": "G-0002",
      "acceptedAt": "2026-12-08T22:10:08",
      "status": "accepted",
      "receipt": {
        "receiptId": "RC-0001",
        "regNo": "REG-20261208-0001",
        "acceptedAt": "2026-12-08T22:10:08",
        "immutable": true
      }
    },
    "logs": [
      {
        "id": "L-0001",
        "draftId": "D-0001",
        "at": "2026-12-08T22:10:08",
        "action": "registration_accepted",
        "actor": "yi",
        "signer": "乙",
        "layoutVersion": "contract-layout-2",
        "styleVersion": "2.0.0",
        "regNo": "REG-20261208-0001",
        "detail": "乙 按 contract-layout-2（2.0.0）提交确认，合同登记服务受理 REG-20261208-0001"
      }
    ],
    "jiaOldWindow": {
      "signer": "乙（yi）",
      "regNo": "REG-20261208-0001",
      "submitDisabled": true,
      "banner": " 该草稿已受理：REG-20261208-0001，签收人 乙，按 contract-layout-2 提交，时间 2026-12-08 22:10:08。 当前窗口为 甲（加载 1.0.0 / contract-layout-1）。 该单已由 乙 完成；甲 的原提交资格不恢复，旧窗不得重新发起登记。 "
    }
  },
  "drillA_responseLost_reachedService": {
    "draftId": "D-0001",
    "acceptedRegistration": {
      "id": "R-0001",
      "regNo": "REG-20261208-0001",
      "draftId": "D-0001",
      "actor": "yi",
      "signer": "乙",
      "actorLabel": "接手登记员 · 乙（新布局窗口）",
      "layoutVersion": "contract-layout-2",
      "styleVersion": "2.0.0",
      "fields": {
        "contractName": "失响应-已到达合同",
        "signatories": "甲（旧窗）/ 乙（接手）",
        "signDate": "2026-12-08",
        "amount": "990000",
        "manager": "甲",
        "notes": "失响应-已到达"
      },
      "grantId": "G-0002",
      "acceptedAt": "2026-12-08T22:10:09",
      "status": "accepted",
      "receipt": {
        "receiptId": "RC-0001",
        "regNo": "REG-20261208-0001",
        "acceptedAt": "2026-12-08T22:10:09",
        "immutable": true
      }
    },
    "detailById": {
      "id": "R-0001",
      "regNo": "REG-20261208-0001",
      "draftId": "D-0001",
      "actor": "yi",
      "signer": "乙",
      "actorLabel": "接手登记员 · 乙（新布局窗口）",
      "layoutVersion": "contract-layout-2",
      "styleVersion": "2.0.0",
      "fields": {
        "contractName": "失响应-已到达合同",
        "signatories": "甲（旧窗）/ 乙（接手）",
        "signDate": "2026-12-08",
        "amount": "990000",
        "manager": "甲",
        "notes": "失响应-已到达"
      },
      "grantId": "G-0002",
      "acceptedAt": "2026-12-08T22:10:09",
      "status": "accepted",
      "receipt": {
        "receiptId": "RC-0001",
        "regNo": "REG-20261208-0001",
        "acceptedAt": "2026-12-08T22:10:09",
        "immutable": true
      }
    },
    "logs": [
      {
        "id": "L-0001",
        "draftId": "D-0001",
        "at": "2026-12-08T22:10:09",
        "action": "registration_accepted",
        "actor": "yi",
        "signer": "乙",
        "layoutVersion": "contract-layout-2",
        "styleVersion": "2.0.0",
        "regNo": "REG-20261208-0001",
        "detail": "乙 按 contract-layout-2（2.0.0）提交确认，合同登记服务受理 REG-20261208-0001"
      }
    ],
    "rollback": {
      "to": "1.0.0"
    },
    "rollbackLookup": {
      "lookupNo": "REG-20261208-0001",
      "style": {
        "version": "1.0.0",
        "layout": "contract-layout-1",
    
```