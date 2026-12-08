"""样式独立交付 + 合同登记交接领域引擎。

设计要点
--------
* 两个入口渠道 ``feedback``（静态反馈台）与 ``contract``（合同列表/登记工作台）
  各自拥有不可变版本包（``releases/<channel>/<version>/``）与独立的
  发布指针、历史和回滚目标，发布/回滚互不影响。
* 每个版本清单携带布局契约（字段集、焦点序列、动作钩子与视觉顺序），
  兼容检查据此区分 compatible / layout-changed / incompatible。
* 合同登记服务只按“草稿当前实际获准的布局版本 + 一次性确认许可”决定受理：
  保留甲的原签权时乙只能发起交接；甲窗升级接事后旧许可立即作废，
  乙必须核对迁入字段并领取绑定新布局的许可才能提交。
* 受理记录（Registration）不可变；操作日志仅追加，支持演练级延迟投递；
  核销可凭登记回执先行，日志到达后只作核对。

状态以 JSON 原子落盘到 ``$DELIVERY_HOME/state.json``，进程内加锁。
"""
from __future__ import annotations

import json
import os
import re
import threading
from datetime import datetime
from pathlib import Path
from typing import Any

DELIVERY_HOME = Path(
    os.environ.get("DELIVERY_HOME")
    or Path(__file__).resolve().parents[3] / "delivery"
).resolve()
RELEASES_DIR = DELIVERY_HOME / "releases"
TOKENS_DIR = DELIVERY_HOME / "tokens"
STATE_PATH = DELIVERY_HOME / "state.json"

CHANNELS = ("feedback", "contract")
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+$")

ACTORS: dict[str, dict[str, str]] = {
    "jia": {"id": "jia", "name": "甲", "label": "业务登记员 · 甲（旧布局窗口）"},
    "yi": {"id": "yi", "name": "乙", "label": "接手登记员 · 乙（新布局窗口）"},
    "seat": {"id": "seat", "name": "发布席", "label": "发布席"},
}

FIELD_DEFS: list[dict[str, str]] = [
    {"key": "contractName", "label": "合同名称", "required": "true"},
    {"key": "signatories", "label": "签署方", "required": "true"},
    {"key": "signDate", "label": "签署日期", "required": "true"},
    {"key": "amount", "label": "合同金额（元）", "required": "false"},
    {"key": "manager", "label": "负责人", "required": "true"},
    {"key": "notes", "label": "附注", "required": "false"},
]
FIELD_KEYS = [f["key"] for f in FIELD_DEFS]
REQUIRED_KEYS = [f["key"] for f in FIELD_DEFS if f["required"] == "true"]

SEED_CONTRACTS = [
    {"id": "C-1001", "name": "智慧城市运维服务合同", "signatories": "市城市科技局 / 云启科技有限公司",
     "signDate": "2026-11-20", "amount": 1280000, "manager": "周岚", "status": "已登记", "regNo": "CONT-0007"},
    {"id": "C-1002", "name": "数据平台二期采购合同", "signatories": "华信数据集团 / 数衡软件股份有限公司",
     "signDate": "2026-12-02", "amount": 3560000, "manager": "陈默", "status": "待确认", "regNo": "CONT-0012"},
    {"id": "C-1003", "name": "临江办公楼物业服务合同", "signatories": "临江置业有限公司 / 安和物业服务有限公司",
     "signDate": "2026-12-05", "amount": 486000, "manager": "林莎", "status": "草稿", "regNo": None},
    {"id": "C-1004", "name": "跨区域专线网络服务合同", "signatories": "北方通信管理处 / 联线网络有限公司",
     "signDate": "2026-12-06", "amount": 720000, "manager": "赵珩", "status": "草稿", "regNo": None},
]


class DeliveryError(Exception):
    """业务/兼容拒绝；router 负责转成 HTTP 响应。"""

    def __init__(self, code: str, message: str, status: int = 400, extra: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.extra = extra or {}


def now_iso() -> str:
    return datetime.now().replace(microsecond=0).isoformat()


def today_compact() -> str:
    return datetime.now().strftime("%Y%m%d")


def version_key(v: str) -> tuple[int, ...]:
    parts = re.findall(r"\d+", v)
    return tuple(int(p) for p in parts) if parts else (0,)


class DeliveryEngine:
    def __init__(self) -> None:
        self.lock = threading.RLock()
        DELIVERY_HOME.mkdir(parents=True, exist_ok=True)
        self.s: dict[str, Any] = self._load()

    # ------------------------------------------------------------------ state
    def _fresh_state(self) -> dict[str, Any]:
        registry_channels: dict[str, Any] = {}
        for channel in CHANNELS:
            seed = self._seed_active_version(channel)
            registry_channels[channel] = {
                "active": seed,
                "previous": None,
                "history": [
                    {"action": "seed", "version": seed, "at": now_iso(),
                     "actor": "release-system", "note": "仓库内置初始可服务版本"}
                ],
            }
        return {
            "stateVersion": 1,
            "createdAt": now_iso(),
            "seq": {"draft": 0, "registration": 0, "log": 0, "writeoff": 0, "handover": 0, "grant": 0},
            "registry": {"channels": registry_channels},
            "tokens": {
                "common-font": {
                    "name": "公共字号令牌",
                    "retention": "latest-only",
                    "active": "1.0.0",
                    "servable": {"1.0.0": True, "1.1.0": True},
                    "history": [{"action": "seed", "version": "1.0.0", "at": now_iso(),
                                 "note": "公共字号 16px 令牌初始版本"}],
                }
            },
            "contracts": [dict(c) for c in SEED_CONTRACTS],
            "drafts": {},
            "registrations": [],
            "logs": [],
            "pendingLogs": [],
            "writeoffs": [],
            "events": [],
            "faults": {"dropSubmitResponse": False, "delayLog": False},
        }

    def _seed_active_version(self, channel: str) -> str:
        for rel in self.list_releases(channel):
            if rel.get("seedActive"):
                return rel["version"]
        versions = [r["version"] for r in self.list_releases(channel)]
        return sorted(versions, key=version_key)[0] if versions else "1.0.0"

    def _load(self) -> dict[str, Any]:
        if STATE_PATH.exists():
            try:
                data = json.loads(STATE_PATH.read_text(encoding="utf-8"))
                if isinstance(data, dict) and "registry" in data:
                    return data
            except (json.JSONDecodeError, OSError):
                pass
        state = self._fresh_state()
        self._write(state)
        return state

    def _write(self, state: dict[str, Any] | None = None) -> None:
        state = state or self.s
        tmp = STATE_PATH.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, STATE_PATH)

    def save(self) -> None:
        self._write(self.s)

    def reset(self) -> dict[str, Any]:
        with self.lock:
            self.s = self._fresh_state()
            self.save()
            self._event("drill_reset", None, "release-seat", "交付状态已重置（注册表回到种子版本，业务数据清空）")
            self.save()
            return self.public_state()

    def _event(self, kind: str, draft_id: str | None, actor: str, detail: str) -> None:
        self.s["events"].append({"at": now_iso(), "type": kind, "draftId": draft_id,
                                 "actor": actor, "detail": detail})
        if len(self.s["events"]) > 800:
            self.s["events"] = self.s["events"][-800:]

    def public_state(self) -> dict[str, Any]:
        return {
            "ok": True,
            "faults": dict(self.s["faults"]),
            "pendingLogCount": len(self.s["pendingLogs"]),
            "draftCount": len(self.s["drafts"]),
            "registrationCount": len(self.s["registrations"]),
            "writeoffCount": len(self.s["writeoffs"]),
        }

    # ------------------------------------------------------------- release catalog
    def list_releases(self, channel: str) -> list[dict[str, Any]]:
        if channel not in CHANNELS:
            raise DeliveryError("UNKNOWN_CHANNEL", f"未知样式渠道：{channel}", 404)
        base = RELEASES_DIR / channel
        out: list[dict[str, Any]] = []
        if not base.exists():
            return out
        for vdir in sorted((p for p in base.iterdir() if p.is_dir()), key=lambda p: version_key(p.name)):
            if not VERSION_RE.match(vdir.name):
                continue
            mpath = vdir / "manifest.json"
            if not mpath.exists():
                continue
            try:
                manifest = json.loads(mpath.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                continue
            manifest["cssUrl"] = f"/api/delivery/assets/{channel}/{vdir.name}/{manifest.get('css', channel + '.css')}"
            manifest["dir"] = str(vdir)
            out.append(manifest)
        return out

    def get_release(self, channel: str, version: str) -> dict[str, Any]:
        if channel not in CHANNELS:
            raise DeliveryError("UNKNOWN_CHANNEL", f"未知样式渠道：{channel}", 404)
        if not VERSION_RE.match(version or ""):
            raise DeliveryError("BAD_VERSION", f"版本号格式非法：{version}", 400)
        for rel in self.list_releases(channel):
            if rel["version"] == version:
                return rel
        raise DeliveryError("RELEASE_NOT_FOUND", f"{channel}@{version} 样式包不存在", 404)

    def active_version(self, channel: str) -> str:
        return self.s["registry"]["channels"][channel]["active"]

    def active_release(self, channel: str) -> dict[str, Any]:
        return self.get_release(channel, self.active_version(channel))

    def channel_view(self, channel: str) -> dict[str, Any]:
        ch = self.s["registry"]["channels"][channel]
        releases = self.list_releases(channel)
        active = self.get_release(channel, ch["active"])
        return {
            "channel": channel,
            "active": active,
            "previous": ch.get("previous"),
            "history": list(reversed(ch["history"])),
            "releases": [{k: v for k, v in r.items() if k != "dir"} for r in releases],
            "ownership": (
                "反馈台样式独立交付：仅反馈台页面加载本渠道资源。"
                if channel == "feedback"
                else "合同列表/登记工作台样式独立交付：仅合同入口加载本渠道资源。"
            ),
        }

    def compare(self, channel: str, from_version: str, to_version: str) -> dict[str, Any]:
        a = self.get_release(channel, from_version)
        b = self.get_release(channel, to_version)
        ca, cb = a.get("contract", {}), b.get("contract", {})
        checks: list[dict[str, Any]] = []

        def add(name: str, ok: bool, detail: str) -> None:
            checks.append({"name": name, "ok": bool(ok), "detail": detail})

        sel_a, sel_b = list(ca.get("requiredSelectors", [])), list(cb.get("requiredSelectors", []))
        missing_selectors = [s for s in sel_a if s not in sel_b]
        added_selectors = [s for s in sel_b if s not in sel_a]
        add("required_selectors", not missing_selectors,
            f"必需钩子 {len(sel_a)} 个；新版本缺失 {missing_selectors or '无'}；新增 {added_selectors or '无'}")

        fields_a, fields_b = list(ca.get("fields", [])), list(cb.get("fields", []))
        add("fields_contract", fields_a == fields_b,
            f"字段集一致：{fields_a}" if fields_a == fields_b
            else f"字段集变化：{fields_a} -> {fields_b}")

        focus_a, focus_b = list(ca.get("focusOrder", [])), list(cb.get("focusOrder", []))
        add("focus_sequence", focus_a == focus_b,
            f"焦点序列一致：{focus_a}" if focus_a == focus_b
            else f"焦点序列变化：{focus_a} -> {focus_b}")

        actions_a = {x["action"]: x for x in ca.get("actions", [])}
        actions_b = {x["action"]: x for x in cb.get("actions", [])}
        removed_actions = sorted(set(actions_a) - set(actions_b))
        add("action_hooks", not removed_actions,
            f"动作钩子保留：{sorted(actions_b)}；被移除：{removed_actions or '无'}")

        order_a = ca.get("actionOrder", [a_["action"] for a_ in ca.get("actions", [])])
        order_b = ca.get("actionOrder", []) or [x["action"] for x in cb.get("actions", [])]
        order_b = cb.get("actionOrder", order_b)
        order_changed = order_a != order_b
        add("visual_action_order", not order_changed,
            f"视觉动作顺序 {order_a} -> {order_b}" + ("（位置互换）" if order_changed else "（不变）"))

        layout_changed = a.get("layoutVersion") != b.get("layoutVersion")
        font_changed = a.get("fontBasePx") != b.get("fontBasePx")
        add("layout_version", not layout_changed,
            f"布局版本 {a.get('layoutVersion')} -> {b.get('layoutVersion')}")
        add("font_token", not font_changed,
            f"基准字号 {a.get('fontBasePx')}px -> {b.get('fontBasePx')}px")

        hard_fail = bool(missing_selectors or fields_a != fields_b or focus_a != focus_b or removed_actions)
        if hard_fail:
            verdict = "incompatible"
            recommendation = "拒绝直接切换：先迁移草稿契约并升级页面/表单。"
        elif layout_changed or order_changed:
            verdict = "layout-changed"
            recommendation = ("样式可切换，但旧布局的一次性确认许可不得在新布局写入；"
                              "在办草稿须保留旧窗完成，或由接手人核对迁入字段并重新获权。")
        elif font_changed:
            verdict = "compatible"
            recommendation = "纯字号令牌变化，钩子/焦点/动作顺序不变；旧窗口可继续使用已加载样式，新窗口取新版本。"
        else:
            verdict = "compatible"
            recommendation = "同布局兼容切换，在办字段与焦点序列不受影响。"
        return {
            "channel": channel, "from": from_version, "to": to_version,
            "fromLayout": a.get("layoutVersion"), "toLayout": b.get("layoutVersion"),
            "verdict": verdict, "layoutChanged": layout_changed or order_changed,
            "fontChanged": font_changed, "checks": checks,
            "migrationRequired": verdict == "layout-changed",
            "recommendation": recommendation,
        }

    def publish(self, channel: str, version: str, *, note: str | None = None,
                confirm_layout_change: bool = False, force: bool = False,
                actor: str = "release-seat") -> dict[str, Any]:
        with self.lock:
            target = self.get_release(channel, version)
            current_version = self.active_version(channel)
            compat = self.compare(channel, current_version, version) if current_version != version else {
                "verdict": "same", "checks": [], "migrationRequired": False}
            if compat["verdict"] == "incompatible" and not force:
                raise DeliveryError("COMPAT_INCOMPATIBLE",
                                    "兼容检查不通过，禁止发布；请先修复契约差异或使用 force。", 409, compat)
            if compat["verdict"] == "layout-changed" and not confirm_layout_change and not force:
                raise DeliveryError("LAYOUT_CHANGE_CONFIRM_REQUIRED",
                                    "新版本改变了动作布局顺序，需发布席确认布局切换与签权迁移策略。",
                                    409, compat)
            ch = self.s["registry"]["channels"][channel]
            ch["previous"] = current_version
            ch["active"] = version
            ch["history"].append({
                "action": "publish", "from": current_version, "to": version,
                "at": now_iso(), "actor": actor,
                "note": note or target.get("notes") or "",
                "train": target.get("train"), "compatVerdict": compat.get("verdict"),
            })
            self._event("style_publish", None, actor,
                        f"{channel} {current_version} -> {version}（{compat.get('verdict')}）")
            self.save()
            return {"channel": channel, "active": target, "previous": current_version, "compat": compat}

    def rollback(self, channel: str, version: str | None = None,
                 actor: str = "release-seat") -> dict[str, Any]:
        with self.lock:
            ch = self.s["registry"]["channels"][channel]
            current_version = ch["active"]
            target_version = version or ch.get("previous")
            if not target_version:
                raise DeliveryError("NO_ROLLBACK_TARGET", "没有可回滚的历史版本", 409)
            target = self.get_release(channel, target_version)
            compat = self.compare(channel, current_version, target_version) if current_version != target_version else {
                "verdict": "same", "checks": [], "migrationRequired": False}
            ch["previous"] = current_version
            ch["active"] = target_version
            ch["history"].append({
                "action": "rollback", "from": current_version, "to": target_version,
                "at": now_iso(), "actor": actor,
                "note": f"回滚到 {target_version}", "compatVerdict": compat.get("verdict"),
            })
            self._event("style_rollback", None, actor,
                        f"{channel} {current_version} 回滚 -> {target_version}（{compat.get('verdict')}）")
            self.save()
            return {"channel": channel, "active": target, "previous": current_version, "compat": compat}

    # ------------------------------------------------------------- shared tokens
    def token_view(self) -> dict[str, Any]:
        return dict(self.s["tokens"])

    def activate_token_train(self, train: str = "common-font", version: str = "1.1.0") -> dict[str, Any]:
        with self.lock:
            tok = self.s["tokens"].get(train)
            if tok is None:
                raise DeliveryError("UNKNOWN_TOKEN_TRAIN", f"未知公共样式列车：{train}", 404)
            if version not in tok["servable"]:
                raise DeliveryError("TOKEN_VERSION_UNKNOWN", f"令牌版本 {version} 不存在", 404)
            old = tok["active"]
            tok["active"] = version
            if tok.get("retention") == "latest-only":
                for v in list(tok["servable"]):
                    tok["servable"][v] = (v == version)
            tok["history"].append({"action": "activate", "from": old, "to": version,
                                    "at": now_iso(), "note": "公共字号列车切换；旧令牌按 latest-only 下线"})
            self._event("token_train_activate", None, "release-seat",
                        f"公共字号令牌 {train} {old} -> {version}，仅保留该版本可服务")
            self.save()
            return dict(tok)

    def token_asset_path(self, train: str, version: str, filename: str) -> Path:
        if not SAFE_NAME_RE.match(train) or not VERSION_RE.match(version) or not SAFE_NAME_RE.match(filename):
            raise DeliveryError("BAD_TOKEN_PATH", "非法令牌资源路径", 400)
        tok = self.s["tokens"].get(train)
        if tok is None:
            raise DeliveryError("UNKNOWN_TOKEN_TRAIN", f"未知公共样式列车：{train}", 404)
        if not tok.get("servable", {}).get(version, False):
            raise DeliveryError("TOKEN_RETIRED",
                                f"公共样式 {train}@{version} 已下线：当前仅 {tok['active']} 可服务；"
                                "已打开的旧窗口仍使用其加载时的样式。", 410,
                                {"active": tok["active"]})
        path = (TOKENS_DIR / train / version / filename).resolve()
        root = (TOKENS_DIR / train / version).resolve()
        if root not in path.parents or not path.is_file():
            raise DeliveryError("TOKEN_ASSET_NOT_FOUND", "令牌资源不存在", 404)
        return path

    # ------------------------------------------------------------------ drafts
    def _next_seq(self, key: str) -> int:
        self.s["seq"][key] += 1
        return self.s["seq"][key]

    def _new_id(self, prefix: str, key: str, width: int = 4) -> str:
        return f"{prefix}-{self._next_seq(key):0{width}d}"

    def _authority_view(self, draft: dict[str, Any]) -> dict[str, Any] | None:
        auth = draft.get("authority")
        if not auth:
            return None
        grant = next((g for g in draft["grants"] if g["id"] == auth.get("grantId")), None)
        return {**auth, "grantState": grant["state"] if grant else "missing",
                "actorName": ACTORS.get(auth["actor"], {}).get("name", auth["actor"])}

    def draft_view(self, draft: dict[str, Any]) -> dict[str, Any]:
        reg = self.registration_for_draft(draft["id"])
        return {
            **draft,
            "authorityView": self._authority_view(draft),
            "registration": reg,
            "fieldDefs": FIELD_DEFS,
        }

    def create_draft(self, *, actor: str, style_version: str | None = None,
                     contract_id: str | None = None, fields: dict[str, str] | None = None,
                     focus_trail: list[str] | None = None) -> dict[str, Any]:
        if actor not in ACTORS:
            raise DeliveryError("UNKNOWN_ACTOR", f"未知办理人：{actor}", 400)
        with self.lock:
            release = self.get_release("contract", style_version) if style_version else self.active_release("contract")
            did = self._new_id("D", "draft")
            initial_fields = {k: "" for k in FIELD_KEYS}
            if fields:
                for k in FIELD_KEYS:
                    if k in fields and fields[k] is not None:
                        initial_fields[k] = str(fields[k])
            trail = [k for k in (focus_trail or []) if k in FIELD_KEYS]
            last_focused = trail[-1] if trail else None
            gid = self._new_id("G", "grant")
            grant = {
                "id": gid, "actor": actor, "kind": "confirm-once",
                "layoutVersion": release["layoutVersion"], "styleVersion": release["version"],
                "state": "valid", "issuedAt": now_iso(), "usedAt": None,
                "revokedAt": None, "revokeReason": None,
                "basis": "草稿打开时按该布局版本签发的一次确认许可",
            }
            draft = {
                "id": did,
                "contractId": contract_id,
                "title": initial_fields.get("contractName") or "未命名合同待签草稿",
                "status": "in_progress",
                "createdAt": now_iso(), "updatedAt": now_iso(),
                "openedBy": actor,
                "fields": initial_fields,
                "focusOrder": list(FIELD_KEYS),
                "focusTrail": trail,
                "lastFocused": last_focused,
                "pinnedStyle": {"channel": "contract", "version": release["version"],
                                "layoutVersion": release["layoutVersion"], "cssUrl": release["cssUrl"]},
                "windows": [{"actor": actor, "styleVersion": release["version"],
                             "layoutVersion": release["layoutVersion"], "openedAt": now_iso(),
                             "lastSeen": now_iso()}],
                "grants": [grant],
                "authority": {"actor": actor, "layoutVersion": release["layoutVersion"],
                              "styleVersion": release["version"], "grantId": gid,
                              "basis": "original-signing-right"},
                "handovers": [],
                "migration": None,
                "registrationId": None,
                "writeoffId": None,
                "closeAttempts": [],
                "submissions": [],
            }
            self.s["drafts"][did] = draft
            self._event("draft_created", did, actor,
                        f"打开待签草稿，锁定 contract@{release['version']} / {release['layoutVersion']}，签发 {gid}")
            self.save()
            return self.draft_view(draft)

    def get_draft(self, draft_id: str) -> dict[str, Any]:
        draft = self.s["drafts"].get(draft_id)
        if draft is None:
            raise DeliveryError("DRAFT_NOT_FOUND", f"草稿 {draft_id} 不存在", 404)
        return self.draft_view(draft)

    def list_drafts(self) -> list[dict[str, Any]]:
        return [self.draft_view(d) for d in
                sorted(self.s["drafts"].values(), key=lambda d: d["createdAt"], reverse=True)]

    def _require_draft(self, draft_id: str) -> dict[str, Any]:
        draft = self.s["drafts"].get(draft_id)
        if draft is None:
            raise DeliveryError("DRAFT_NOT_FOUND", f"草稿 {draft_id} 不存在", 404)
        return draft

    def save_draft(self, draft_id: str, *, fields: dict[str, Any] | None = None,
                   focus_trail: list[str] | None = None, last_focused: str | None = None,
                   actor: str | None = None, style_version: str | None = None,
                   layout_version: str | None = None) -> dict[str, Any]:
        with self.lock:
            draft = self._require_draft(draft_id)
            if fields:
                for k in FIELD_KEYS:
                    if k in fields and fields[k] is not None:
                        draft["fields"][k] = str(fields[k])
                draft["title"] = draft["fields"].get("contractName") or draft["title"]
            if focus_trail is not None:
                draft["focusTrail"] = [k for k in focus_trail if k in FIELD_KEYS][-50:]
            if last_focused is not None:
                draft["lastFocused"] = last_focused if last_focused in FIELD_KEYS else None
                if last_focused in FIELD_KEYS and last_focused not in draft["focusTrail"]:
                    draft["focusTrail"].append(last_focused)
            draft["updatedAt"] = now_iso()
            if actor:
                win = next((w for w in draft["windows"] if w["actor"] == actor
                            and w.get("styleVersion") == (style_version or w.get("styleVersion"))), None)
                if win is None and style_version:
                    win = {"actor": actor, "styleVersion": style_version,
                           "layoutVersion": layout_version, "openedAt": now_iso(), "lastSeen": now_iso()}
                    draft["windows"].append(win)
                elif win is not None:
                    win["lastSeen"] = now_iso()
                    if layout_version:
                        win["layoutVersion"] = layout_version
            self.save()
            return self.draft_view(draft)

    def record_session(self, draft_id: str, *, actor: str, style_version: str,
                      layout_version: str) -> dict[str, Any]:
        return self.save_draft(draft_id, actor=actor, style_version=style_version,
                               layout_version=layout_version)

    def request_handover(self, draft_id: str, *, from_actor: str, to_actor: str,
                         note: str | None = None) -> dict[str, Any]:
        """保留原签权的交接：乙只能发起请求，不改变权威与许可。"""
        with self.lock:
            draft = self._require_draft(draft_id)
            hid = self._new_id("H", "handover")
            handover = {
                "id": hid, "mode": "request", "status": "requested",
                "from": from_actor, "to": to_actor,
                "at": now_iso(), "note": note or "乙发起交接；甲保留原布局一次确认许可，乙不能提交",
            }
            draft["handovers"].append(handover)
            if draft["status"] == "in_progress":
                draft["status"] = "handover_requested"
            draft["updatedAt"] = now_iso()
            self._event("handover_requested", draft_id, to_actor,
                        f"乙向甲发起交接 {hid}（保留 {draft['authority']['actor']} 的原签权）")
            self.save()
            return {"draft": self.draft_view(draft), "handover": handover}

    def takeover_upgrade(self, draft_id: str, *, to_actor: str = "yi",
                         target_version: str | None = None) -> dict[str, Any]:
        """甲窗升级 / 乙按新版接手：旧许可全部作废，迁移字段待乙核对后重新获权。"""
        with self.lock:
            draft = self._require_draft(draft_id)
            target = self.get_release("contract", target_version) if target_version else self.active_release("contract")
            old_layout = draft["authority"]["layoutVersion"] if draft.get("authority") else draft["pinnedStyle"]["layoutVersion"]
            old_version = draft["authority"].get("styleVersion") if draft.get("authority") else draft["pinnedStyle"]["version"]
            revoked = []
            for g in draft["grants"]:
                if g["state"] == "valid" and g["layoutVersion"] == old_layout:
                    g["state"] = "revoked"
                    g["revokedAt"] = now_iso()
                    g["revokeReason"] = f"upgrade-takeover:{target['layoutVersion']}"
                    revoked.append(g["id"])
            hid = self._new_id("H", "handover")
            handover = {
                "id": hid, "mode": "takeover", "status": "migrated",
                "from": draft["openedBy"], "to": to_actor,
                "at": now_iso(),
                "note": f"甲窗升级到 {target['version']}/{target['layoutVersion']}；旧签许可 {revoked} 作废，乙须先核对迁入字段",
                "revokedGrants": revoked,
            }
            draft["handovers"].append(handover)
            draft["migration"] = {
                "fromLayout": old_layout, "fromVersion": old_version,
                "toLayout": target["layoutVersion"], "toVersion": target["version"],
                "fieldsMigrated": True, "verifiedBy": None, "verifiedAt": None,
                "checkedFields": [], "grantId": None,
            }
            draft["authority"] = None
            draft["status"] = "migration_pending_verify"
            draft["updatedAt"] = now_iso()
            self._event("takeover_upgrade", draft_id, to_actor,
                        f"乙按 {target['version']} 接手；旧布局许可作废 {revoked}，等待字段核对")
            self.save()
            return {"draft": self.draft_view(draft), "handover": handover,
                    "targetRelease": {k: v for k, v in target.items() if k != "dir"}}

    def verify_migration(self, draft_id: str, *, actor: str,
                         checked_fields: list[str] | None = None,
                         all_checked: bool = False) -> dict[str, Any]:
        with self.lock:
            draft = self._require_draft(draft_id)
            mig = draft.get("migration")
            if not mig:
                raise DeliveryError("NO_MIGRATION", "该草稿没有待核对的布局迁移", 409)
            if mig.get("verifiedBy"):
                raise DeliveryError("MIGRATION_ALREADY_VERIFIED",
                                    f"迁移字段已由 {mig['verifiedBy']} 核对，不能重复获权", 409)
            checked = set(checked_fields or [])
            if all_checked:
                checked = set(FIELD_KEYS)
            missing = [k for k in FIELD_KEYS if k not in checked]
            if missing:
                raise DeliveryError("MIGRATION_FIELDS_NOT_CHECKED",
                                    f"尚有迁入字段未核对：{'、'.join(missing)}", 409,
                                    {"missing": missing})
            gid = self._new_id("G", "grant")
            grant = {
                "id": gid, "actor": actor, "kind": "confirm-once",
                "layoutVersion": mig["toLayout"], "styleVersion": mig["toVersion"],
                "state": "valid", "issuedAt": now_iso(), "usedAt": None,
                "revokedAt": None, "revokeReason": None,
                "basis": "接手人核对全部迁入字段后签发的新布局一次确认许可",
            }
            draft["grants"].append(grant)
            mig["verifiedBy"] = actor
            mig["verifiedAt"] = now_iso()
            mig["checkedFields"] = sorted(checked)
            mig["grantId"] = gid
            draft["authority"] = {"actor": actor, "layoutVersion": mig["toLayout"],
                                  "styleVersion": mig["toVersion"], "grantId": gid,
                                  "basis": "migration-verified"}
            draft["status"] = "ready"
            draft["updatedAt"] = now_iso()
            self._event("migration_verified", draft_id, actor,
                        f"{actor} 核对全部迁入字段，领取 {gid}（{mig['toLayout']}）")
            self.save()
            return self.draft_view(draft)

    # ------------------------------------------------------------- registration
    def registration_for_draft(self, draft_id: str) -> dict[str, Any] | None:
        return next((r for r in self.s["registrations"] if r["draftId"] == draft_id), None)

    def get_registration(self, rid: str) -> dict[str, Any]:
        reg = next((r for r in self.s["registrations"] if r["id"] == rid), None)
        if reg is None:
            raise DeliveryError("REGISTRATION_NOT_FOUND", f"登记受理记录 {rid} 不存在", 404)
        return reg

    def list_registrations(self, draft_id: str | None = None) -> list[dict[str, Any]]:
        rows = self.s["registrations"]
        if draft_id:
            rows = [r for r in rows if r["draftId"] == draft_id]
        return list(rows)

    def list_logs(self, draft_id: str | None = None) -> list[dict[str, Any]]:
        rows = self.s["logs"]
        if draft_id:
            rows = [l for l in rows if l["draftId"] == draft_id]
        return list(rows)

    def pending_logs(self, draft_id: str | None = None) -> list[dict[str, Any]]:
        rows = self.s["pendingLogs"]
        if draft_id:
            rows = [l for l in rows if l["draftId"] == draft_id]
        return list(rows)

    def set_faults(self, **faults: Any) -> dict[str, Any]:
        with self.lock:
            for k, v in faults.items():
                if k in self.s["faults"]:
                    self.s["faults"][k] = bool(v)
            self.save()
            return dict(self.s["faults"])

    def release_pending_logs(self) -> list[dict[str, Any]]:
        with self.lock:
            released = list(self.s["pendingLogs"])
            self.s["logs"].extend(released)
            self.s["pendingLogs"] = []
            for entry in released:
                entry.pop("pending", None)
                self._event("operation_log_delivered", entry["draftId"], entry.get("actor", "system"),
                            f"延迟操作日志 {entry['id']} 已投递：{entry.get('action')}")
            self.save()
            return released

    def submit_registration(self, draft_id: str, *, actor: str, grant_id: str | None,
                            layout_version: str, style_version: str | None = None,
                            fields: dict[str, Any] | None = None) -> dict[str, Any]:
        """合同登记服务的受理决策：以草稿当前实际获准的布局版本与许可为准。"""
        with self.lock:
            draft = self._require_draft(draft_id)

            # 幂等：已受理草稿绝不允许第二次登记（旧窗重复提交 / 重试都走到这里）。
            existing = self.registration_for_draft(draft_id)
            if existing is not None:
                draft["submissions"].append({
                    "at": now_iso(), "actor": actor, "layoutVersion": layout_version,
                    "result": "duplicate_blocked", "registrationId": existing["id"],
                    "regNo": existing["regNo"],
                })
                self._event("submit_blocked_duplicate", draft_id, actor,
                            f"重复登记被阻止：{existing['regNo']} 已由 {existing['signer']} 受理")
                self.save()
                raise DeliveryError("DRAFT_ALREADY_ACCEPTED",
                                    f"该草稿已受理，第一次受理编号为 {existing['regNo']}（签收人 {existing['signer']}）；"
                                    "不得重新发起登记，原提交资格不恢复。",
                                    409, {"registration": existing})

            if actor not in ACTORS:
                raise DeliveryError("UNKNOWN_ACTOR", f"未知办理人：{actor}", 400)

            snapshot = dict(draft["fields"])
            if fields:
                for k in FIELD_KEYS:
                    if k in fields and fields[k] is not None:
                        snapshot[k] = str(fields[k])
            missing = [k for k in REQUIRED_KEYS if not snapshot.get(k, "").strip()]
            if missing:
                draft["submissions"].append({"at": now_iso(), "actor": actor,
                                             "layoutVersion": layout_version, "result": "rejected",
                                             "reason": "FIELDS_MISSING", "missing": missing})
                self.save()
                raise DeliveryError("FIELDS_MISSING",
                                    f"必填字段不完整：{'、'.join(missing)}", 422, {"missing": missing})

            grant = None
            if grant_id:
                grant = next((g for g in draft["grants"] if g["id"] == grant_id), None)
                if grant is None:
                    raise DeliveryError("GRANT_NOT_FOUND", f"确认许可 {grant_id} 不存在", 403)
            else:
                candidates = [g for g in draft["grants"] if g["actor"] == actor and g["state"] == "valid"]
                grant = candidates[-1] if candidates else None

            if grant is None:
                auth = self._authority_view(draft)
                raise DeliveryError("NO_CONFIRM_GRANT",
                                    f"{ACTORS[actor]['name']} 当前没有有效确认许可；"
                                    + ("当前可继续提交的是 "
                                       f"{ACTORS.get(auth['actor'], {}).get('name', auth['actor'])}"
                                       f"（{auth['layoutVersion']}）。" if auth else
                                       "草稿处于迁移待核对状态，接手人须先核对迁入字段。"),
                                    403, {"authority": auth})

            if grant["actor"] != actor:
                raise DeliveryError("GRANT_ACTOR_MISMATCH", "许可不属于当前办理人", 403,
                                    {"grantActor": grant["actor"], "actor": actor})
            if grant["state"] == "revoked":
                raise DeliveryError("GRANT_REVOKED",
                                    f"该 {grant['layoutVersion']} 的一次确认许可已作废（{grant.get('revokeReason')}）；"
                                    "旧布局签权不得写入，请按当前获准布局重新核对获权。",
                                    403, {"grant": grant, "authority": self._authority_view(draft)})
            if grant["state"] == "used":
                raise DeliveryError("GRANT_ALREADY_USED", "该一次确认许可已使用，不能再次提交", 409,
                                    {"grantId": grant["id"]})

            auth = draft.get("authority")
            if not auth or auth.get("grantId") != grant["id"]:
                raise DeliveryError("NOT_CURRENT_AUTHORITY",
                                    "该许可不是草稿当前实际获准的签权，服务拒绝受理", 403,
                                    {"authority": self._authority_view(draft), "presentedGrant": grant["id"]})

            if grant["layoutVersion"] != layout_version:
                raise DeliveryError("LAYOUT_VERSION_NOT_AUTHORIZED",
                                    f"提交所用布局 {layout_version} 与许可获准版本 "
                                    f"{grant['layoutVersion']} 不一致；合同登记服务按实际获准的草稿版本受理。",
                                    403,
                                    {"authorizedLayout": grant["layoutVersion"],
                                     "submittedLayout": layout_version,
                                     "authorizedStyle": grant.get("styleVersion")})
            if style_version:
                rel = next((r for r in self.list_releases("contract")
                            if r["version"] == style_version and r["layoutVersion"] == layout_version), None)
                if rel is None:
                    raise DeliveryError("STYLE_LAYOUT_MISMATCH",
                                        f"样式版本 {style_version} 不对应布局 {layout_version}", 400)

            # ---------------- 受理（不可变记录 + 仅追加日志） ----------------
            rseq = self._next_seq("registration")
            rid = f"R-{rseq:04d}"
            reg_no = f"REG-{today_compact()}-{rseq:04d}"
            accepted_at = now_iso()
            reg = {
                "id": rid,
                "regNo": reg_no,
                "draftId": draft_id,
                "actor": actor,
                "signer": ACTORS[actor]["name"],
                "actorLabel": ACTORS[actor]["label"],
                "layoutVersion": layout_version,
                "styleVersion": style_version or grant.get("styleVersion"),
                "fields": snapshot,
                "grantId": grant["id"],
                "acceptedAt": accepted_at,
                "status": "accepted",
                "receipt": {"receiptId": f"RC-{rseq:04d}", "regNo": reg_no,
                            "acceptedAt": accepted_at, "immutable": True},
            }
            self.s["registrations"].append(reg)

            grant["state"] = "used"
            grant["usedAt"] = accepted_at
            draft["fields"] = snapshot
            draft["registrationId"] = rid
            draft["status"] = "registered"
            draft["registeredAt"] = accepted_at
            draft["submissions"].append({
                "at": accepted_at, "actor": actor, "layoutVersion": layout_version,
                "styleVersion": reg["styleVersion"], "result": "accepted",
                "registrationId": rid, "regNo": reg_no,
            })

            lseq = self._next_seq("log")
            log_entry = {
                "id": f"L-{lseq:04d}", "draftId": draft_id, "at": accepted_at,
                "action": "registration_accepted", "actor": actor, "signer": reg["signer"],
                "layoutVersion": layout_version, "styleVersion": reg["styleVersion"],
                "regNo": reg_no,
                "detail": f"{reg['signer']} 按 {layout_version}（{reg['styleVersion']}）提交确认，"
                          f"合同登记服务受理 {reg_no}",
            }
            if self.s["faults"].get("delayLog"):
                log_entry["pending"] = True
                self.s["pendingLogs"].append(log_entry)
            else:
                self.s["logs"].append(log_entry)

            self._event("registration_accepted", draft_id, actor,
                        f"受理 {reg_no}：签收人 {reg['signer']}，布局 {layout_version}")
            self.save()
            return reg

    def close_case(self, draft_id: str, *, actor: str) -> dict[str, Any]:
        with self.lock:
            draft = self._require_draft(draft_id)
            reg = self.registration_for_draft(draft_id)
            attempt = {"at": now_iso(), "actor": actor,
                       "actorName": ACTORS.get(actor, {}).get("name", actor)}
            if reg is not None:
                attempt.update({"result": "blocked_already_registered",
                                 "registrationId": reg["id"], "regNo": reg["regNo"]})
                draft["closeAttempts"].append(attempt)
                self._event("close_case_blocked", draft_id, actor,
                            f"结案尝试被阻止：{reg['regNo']} 已受理（{reg['signer']}）")
                self.save()
                raise DeliveryError("CASE_CLOSE_BLOCKED",
                                    f"草稿已受理为 {reg['regNo']}（签收人 {reg['signer']}），"
                                    "结案动作不会重新发起登记。", 409,
                                    {"registration": reg, "attempt": attempt})
            attempt.update({"result": "closed_without_registration"})
            draft["closeAttempts"].append(attempt)
            draft["status"] = "closed"
            self._event("close_case", draft_id, actor, "无受理记录，草稿结案")
            self.save()
            return {"closed": True, "draft": self.draft_view(draft), "attempt": attempt}

    # ---------------------------------------------------------------- writeoff
    def list_writeoffs(self) -> list[dict[str, Any]]:
        return list(self.s["writeoffs"])

    def create_writeoff(self, draft_id: str, *, basis: str, operator: str = "seat") -> dict[str, Any]:
        if basis not in ("receipt", "awaiting_log", "log"):
            raise DeliveryError("BAD_WRITE_OFF_BASIS", "核销依据只能是 receipt / awaiting_log / log", 400)
        with self.lock:
            draft = self._require_draft(draft_id)
            reg = self.registration_for_draft(draft_id)
            existing = next((w for w in self.s["writeoffs"] if w["draftId"] == draft_id
                             and w["status"] == "confirmed"), None)
            if existing:
                raise DeliveryError("WRITE_OFF_EXISTS",
                                    f"草稿已核销：{existing['id']}（{existing['basis']}）", 409,
                                    {"writeoff": existing})
            wid = self._new_id("W", "writeoff")
            base = {"id": wid, "draftId": draft_id, "operator": operator, "at": now_iso(),
                    "regNo": reg["regNo"] if reg else None,
                    "acceptor": reg["signer"] if reg else None,
                    "layoutVersion": reg["layoutVersion"] if reg else None}
            if basis == "receipt":
                if reg is None:
                    raise DeliveryError("NO_RECEIPT",
                                        "登记详情中尚无已保存回执，不能凭回执核销；可改为保留待核。", 409)
                wo = {**base, "basis": "receipt", "status": "confirmed",
                      "confirmedAt": now_iso(), "logCrossCheck": None}
                self.s["writeoffs"].append(wo)
                draft["writeoffId"] = wid
                draft["status"] = "written_off"
                self._event("writeoff_confirmed", draft_id, operator,
                            f"凭登记回执 {reg['regNo']} 核销 {wid}")
            elif basis == "awaiting_log":
                wo = {**base, "basis": "awaiting_log", "status": "pending_verification",
                      "confirmedAt": None, "logCrossCheck": None}
                self.s["writeoffs"].append(wo)
                draft["writeoffId"] = wid
                if draft["status"] == "registered":
                    draft["status"] = "writeoff_pending"
                self._event("writeoff_pending", draft_id, operator,
                            f"回退确认 {wid} 保留待核，等待操作日志确认实际受理人")
            else:  # basis == log
                logs = self.list_logs(draft_id)
                accept_log = next((l for l in logs if l["action"] == "registration_accepted"), None)
                if accept_log is None:
                    raise DeliveryError("LOG_NOT_VISIBLE",
                                        "操作日志尚未出现，不能凭日志核销；可先凭回执核销或保留待核。", 409)
                if reg is None:
                    raise DeliveryError("NO_RECEIPT", "有日志但登记详情缺失，数据不一致，禁止核销", 409)
                match = self._log_matches_reg(accept_log, reg)
                wo = {**base, "basis": "log", "status": "confirmed", "confirmedAt": now_iso(),
                      "logCrossCheck": {"matched": match, "logId": accept_log["id"],
                                        "logSigner": accept_log["signer"],
                                        "logLayout": accept_log["layoutVersion"],
                                        "regSigner": reg["signer"],
                                        "regLayout": reg["layoutVersion"]}}
                if not match:
                    raise DeliveryError("CROSSCHECK_MISMATCH", "日志受理人与登记详情不一致", 409,
                                        {"log": accept_log, "registration": reg})
                self.s["writeoffs"].append(wo)
                draft["writeoffId"] = wid
                draft["status"] = "written_off"
                self._event("writeoff_confirmed", draft_id, operator,
                            f"凭操作日志 {accept_log['id']} 核销 {wid}，受理人核对一致")
            self.save()
            return wo

    def confirm_writeoff_by_log(self, wid: str, *, operator: str = "seat") -> dict[str, Any]:
        with self.lock:
            wo = next((w for w in self.s["writeoffs"] if w["id"] == wid), None)
            if wo is None:
                raise DeliveryError("WRITEOFF_NOT_FOUND", f"核销单 {wid} 不存在", 404)
            if wo["status"] == "confirmed":
                return wo
            draft = self._require_draft(wo["draftId"])
            reg = self.registration_for_draft(wo["draftId"])
            log = next((l for l in self.list_logs(wo["draftId"])
                        if l["action"] == "registration_accepted"), None)
            if log is None:
                raise DeliveryError("LOG_NOT_VISIBLE", "操作日志仍未出现，继续保留待核", 409)
            if reg is None:
                raise DeliveryError("NO_RECEIPT", "登记详情缺失，无法核对", 409)
            match = self._log_matches_reg(log, reg)
            wo["status"] = "confirmed"
            wo["basis"] = "log"
            wo["confirmedAt"] = now_iso()
            wo["operator"] = operator
            wo["logCrossCheck"] = {"matched": match, "logId": log["id"],
                                   "logSigner": log["signer"], "logLayout": log["layoutVersion"],
                                   "regSigner": reg["signer"], "regLayout": reg["layoutVersion"]}
            if not match:
                raise DeliveryError("CROSSCHECK_MISMATCH", "后到日志与已确认提交人不一致，不得改变已确认提交人", 409,
                                    wo["logCrossCheck"])
            draft["status"] = "written_off"
            self._event("writeoff_confirmed_by_log", wo["draftId"], operator,
                        f"日志 {log['id']} 到达并核对一致，核销 {wid}")
            self.save()
            return wo

    @staticmethod
    def _log_matches_reg(log: dict[str, Any], reg: dict[str, Any]) -> bool:
        return (log.get("regNo") == reg["regNo"]
                and log.get("actor") == reg["actor"]
                and log.get("layoutVersion") == reg["layoutVersion"])


engine = DeliveryEngine()
