"""交付子系统 HTTP 路由：样式渠道发布/回滚/兼容检查、版本化资源、
草稿与签权交接、登记受理、操作日志、演练故障与核销。
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, Query
from fastapi.responses import FileResponse, JSONResponse

from app.delivery.engine import (
    CHANNELS,
    DELIVERY_HOME,
    DeliveryError,
    engine,
)

router = APIRouter(prefix="/api/delivery", tags=["样式独立交付与合同登记"])


def error_response(err: DeliveryError) -> JSONResponse:
    payload: dict[str, Any] = {"ok": False, "code": err.code, "message": err.message}
    payload.update(err.extra)
    return JSONResponse(status_code=err.status, content=payload)


# ---------------------------------------------------------------- style channels
@router.get("/channels")
def list_channels() -> dict[str, Any]:
    return {"ok": True, "channels": [engine.channel_view(c) for c in CHANNELS]}


@router.get("/channels/{channel}")
def get_channel(channel: str) -> dict[str, Any]:
    return {"ok": True, **engine.channel_view(channel)}


@router.get("/channels/{channel}/releases/{version}")
def get_release(channel: str, version: str) -> dict[str, Any]:
    rel = engine.get_release(channel, version)
    return {"ok": True, "release": {k: v for k, v in rel.items() if k != "dir"}}


@router.post("/channels/{channel}/publish")
def publish_release(channel: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    result = engine.publish(
        channel,
        payload["version"],
        note=payload.get("note"),
        confirm_layout_change=bool(payload.get("confirmLayoutChange")),
        force=bool(payload.get("force")),
        actor=payload.get("actor", "release-seat"),
    )
    return {"ok": True, **result}


@router.post("/channels/{channel}/rollback")
def rollback_release(channel: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    result = engine.rollback(
        channel,
        version=payload.get("version"),
        actor=payload.get("actor", "release-seat"),
    )
    return {"ok": True, **result}


@router.get("/compat/check")
def compat_check(channel: str, frm: str = Query(..., alias="from"), to: str = Query(...)) -> dict[str, Any]:
    return {"ok": True, "report": engine.compare(channel, frm, to)}


@router.get("/assets/{channel}/{version}/{filename}")
def style_asset(channel: str, version: str, filename: str) -> FileResponse:
    rel = engine.get_release(channel, version)
    if filename != rel.get("css"):
        # 只允许取清单声明的样式文件，避免目录穿越。
        raise DeliveryError("ASSET_NOT_DECLARED", f"资源 {filename} 未在清单中声明", 404)
    path = Path(rel["dir"]) / filename
    if not path.is_file():
        raise DeliveryError("ASSET_MISSING", f"样式文件缺失：{filename}", 404)
    return FileResponse(
        str(path), media_type="text/css; charset=utf-8",
        headers={"Cache-Control": "public, max-age=31536000, immutable",
                 "X-Style-Build": rel.get("version", "")},
    )


# ---------------------------------------------------------------- shared token train
@router.get("/trains")
def list_trains() -> dict[str, Any]:
    return {"ok": True, "tokens": engine.token_view()}


@router.post("/trains/{train}/activate")
def activate_train(train: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    tok = engine.activate_token_train(train, payload.get("version", "1.1.0"))
    return {"ok": True, "token": tok}


@router.get("/tokens/{train}/{version}/{filename}")
def token_asset(train: str, version: str, filename: str) -> FileResponse:
    path = engine.token_asset_path(train, version, filename)
    return FileResponse(str(path), media_type="text/css; charset=utf-8",
                        headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------- contract list
@router.get("/contracts")
def list_contracts() -> dict[str, Any]:
    return {"ok": True, "items": engine.s["contracts"]}


# ---------------------------------------------------------------- drafts
@router.post("/drafts")
def create_draft(payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    draft = engine.create_draft(
        actor=payload.get("actor", "jia"),
        style_version=payload.get("styleVersion"),
        contract_id=payload.get("contractId"),
        fields=payload.get("fields"),
        focus_trail=payload.get("focusTrail"),
    )
    return {"ok": True, "draft": draft}


@router.get("/drafts")
def list_drafts() -> dict[str, Any]:
    return {"ok": True, "items": engine.list_drafts()}


@router.get("/drafts/{draft_id}")
def get_draft(draft_id: str) -> dict[str, Any]:
    return {"ok": True, "draft": engine.get_draft(draft_id)}


@router.post("/drafts/{draft_id}/save")
def save_draft(draft_id: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    draft = engine.save_draft(
        draft_id,
        fields=payload.get("fields"),
        focus_trail=payload.get("focusTrail"),
        last_focused=payload.get("lastFocused"),
        actor=payload.get("actor"),
        style_version=payload.get("styleVersion"),
        layout_version=payload.get("layoutVersion"),
    )
    return {"ok": True, "draft": draft}


@router.post("/drafts/{draft_id}/session")
def draft_session(draft_id: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    draft = engine.record_session(
        draft_id, actor=payload.get("actor", "jia"),
        style_version=payload["styleVersion"], layout_version=payload["layoutVersion"],
    )
    return {"ok": True, "draft": draft}


@router.post("/drafts/{draft_id}/handover")
def handover(draft_id: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    result = engine.request_handover(
        draft_id, from_actor=payload.get("fromActor", "jia"),
        to_actor=payload.get("toActor", "yi"), note=payload.get("note"),
    )
    return {"ok": True, **result}


@router.post("/drafts/{draft_id}/takeover")
def takeover(draft_id: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    result = engine.takeover_upgrade(
        draft_id, to_actor=payload.get("toActor", "yi"),
        target_version=payload.get("targetVersion"),
    )
    return {"ok": True, **result}


@router.post("/drafts/{draft_id}/verify-migration")
def verify_migration(draft_id: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    draft = engine.verify_migration(
        draft_id, actor=payload.get("actor", "yi"),
        checked_fields=payload.get("checkedFields"),
        all_checked=bool(payload.get("allChecked")),
    )
    return {"ok": True, "draft": draft}


@router.post("/drafts/{draft_id}/submit")
def submit(draft_id: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    reg = engine.submit_registration(
        draft_id,
        actor=payload.get("actor", "jia"),
        grant_id=payload.get("grantId"),
        layout_version=payload.get("layoutVersion", ""),
        style_version=payload.get("styleVersion"),
        fields=payload.get("fields"),
    )
    return {"ok": True, "registration": reg}


@router.post("/drafts/{draft_id}/close-case")
def close_case(draft_id: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    return {"ok": True, **engine.close_case(draft_id, actor=payload.get("actor", "seat"))}


# ---------------------------------------------------------------- registrations / logs
@router.get("/registrations")
def list_registrations(draftId: str | None = None) -> dict[str, Any]:
    return {"ok": True, "items": engine.list_registrations(draftId)}


@router.get("/registrations/by-draft/{draft_id}")
def registration_by_draft(draft_id: str) -> dict[str, Any]:
    reg = engine.registration_for_draft(draft_id)
    return {"ok": True, "registration": reg}


@router.get("/registrations/{rid}")
def get_registration(rid: str) -> dict[str, Any]:
    return {"ok": True, "registration": engine.get_registration(rid)}


@router.get("/logs")
def list_logs(draftId: str | None = None) -> dict[str, Any]:
    return {"ok": True, "items": engine.list_logs(draftId),
            "pending": engine.pending_logs(draftId)}


# ---------------------------------------------------------------- drill controls
@router.get("/drill/state")
def drill_state() -> dict[str, Any]:
    return engine.public_state()


@router.post("/drill/faults")
def set_faults(payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    return {"ok": True, "faults": engine.set_faults(**{
        k: v for k, v in payload.items()
        if k in ("dropSubmitResponse", "delayLog")
    })}


@router.post("/drill/release-logs")
def release_logs() -> dict[str, Any]:
    return {"ok": True, "released": engine.release_pending_logs()}


@router.post("/drill/reset")
def drill_reset() -> dict[str, Any]:
    return engine.reset()


@router.get("/events")
def list_events() -> dict[str, Any]:
    return {"ok": True, "items": list(reversed(engine.s["events"]))}


# ---------------------------------------------------------------- writeoffs
@router.get("/writeoffs")
def list_writeoffs() -> dict[str, Any]:
    return {"ok": True, "items": engine.list_writeoffs()}


@router.post("/writeoffs")
def create_writeoff(payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    wo = engine.create_writeoff(
        payload["draftId"], basis=payload.get("basis", "receipt"),
        operator=payload.get("operator", "seat"),
    )
    return {"ok": True, "writeoff": wo}


@router.post("/writeoffs/{wid}/confirm")
def confirm_writeoff(wid: str, payload: dict[str, Any] = Body(default_factory=dict)) -> dict[str, Any]:
    wo = engine.confirm_writeoff_by_log(wid, operator=payload.get("operator", "seat"))
    return {"ok": True, "writeoff": wo}


# ---------------------------------------------------------------- error handling
from fastapi import Request  # noqa: E402


async def handle_delivery_error(_request: Request, exc: DeliveryError) -> JSONResponse:
    """app.main 通过 app.add_exception_handler(DeliveryError, ...) 注册。"""
    return error_response(exc)
