"""AI 智能合同审查台 后端服务入口。

启动：uvicorn app.main:app --host 127.0.0.1 --port 8000
健康检查：GET /api/health

本入口同时承载：
* 既有业务模块资源路由（/api/{module}）与合同审查 AI（/api/contract-ai）；
* 既有静态反馈台所需的反馈分拣路由（/api/triage）；
* 样式独立发布/回滚与合同登记交接交付子系统（/api/delivery）；
* 交付台静态页面：/（入口门户）、/feedback/（静态反馈台）、
  /contracts/（合同列表与登记工作台）、/release/（发布席核销台），
  以及以 /desk/ 挂载的既有 frontend/public/desk 静态反馈台。
"""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.contract_ai import router as ai_router
from app.config import settings
from app.delivery.router import handle_delivery_error, router as delivery_router
from app.delivery.engine import DeliveryError
from app.routers import ROUTERS
from app.store import store
from app.triage_feature import router as triage_router

BACKEND_DIR = Path(__file__).resolve().parents[1]
WORKSPACE_DIR = BACKEND_DIR.parent
DELIVERY_WEB_DIR = Path(__file__).resolve().parent / "delivery" / "web"
LEGACY_DESK_DIR = WORKSPACE_DIR / "frontend" / "public" / "desk"

app = FastAPI(title="AI 智能合同审查台", version="1.1.0-delivery")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins + ["http://127.0.0.1:8000", "http://localhost:8000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 交付子系统的业务拒绝统一转成 {ok:false,code,message,...}，便于前端按 code 决策。
app.add_exception_handler(DeliveryError, handle_delivery_error)


@app.get("/api/health")
def health() -> dict[str, object]:
    """健康检查：确认服务已经监听、示例数据已经就绪。"""
    return {"ok": True, "app": settings.app_name, "modules": len(store.module_names())}


@app.get("/api/overview")
def overview() -> dict[str, object]:
    """运营概览：把各业务模块的待处理量汇总成看板卡片。"""
    return store.overview()


# 固定/专用前缀路由必须先于 /api/{module} 动态路由注册，
# 否则 /api/delivery、/api/triage 会被单段模块路由吞掉并触发 int 校验。
app.include_router(ai_router)
app.include_router(triage_router)
app.include_router(delivery_router)
for module in ROUTERS:
    app.include_router(module.router)

# 既有静态反馈台（frontend/public/desk）以 /desk/ 原样挂载，
# 其样式引导脚本会改走交付渠道的版本化 CSS。
if LEGACY_DESK_DIR.exists():
    app.mount("/desk", StaticFiles(directory=str(LEGACY_DESK_DIR), html=True), name="legacy-desk")

# 交付台三个入口页面与门户（含 /feedback/、/contracts/、/release/）。
app.mount("/", StaticFiles(directory=str(DELIVERY_WEB_DIR), html=True), name="delivery-web")
