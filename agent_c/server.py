"""Agent C 的 A2A Server（a2a-sdk 0.3，對齊 HW3 §5）。

啟動前先開 fin-calc-mcp：
  uv run python fin_calc_mcp.py   # :8202/mcp
  uv run python server.py         # :8103，Agent Card 在 /.well-known/agent-card.json

Task 狀態對應（HW3 表 6）：
  auth-required   consent_level < 2         → A 回 CONSENT 補徵同意
  input-required  缺自備款等必要欄位        → A 去重後 interrupt() 追問，同一 Task 續送
  working         message/stream 串流進度  → UI 顯示「正在計算資金缺口…」
  completed       Artifact = 共用信封 JSON（DataPart）
  failed          工具重試 2 次仍失敗（共用信封 status=error）
"""
from __future__ import annotations

import asyncio
import json
import os
from contextlib import asynccontextmanager
from typing import Any

import uvicorn
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.apps import A2AStarletteApplication
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import (
    AgentCapabilities,
    AgentCard,
    AgentSkill,
    DataPart,
    Message,
    Part,
    TaskState,
    TextPart,
)
from a2a.utils import new_task
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

from agent_c import REQUIRED_PROFILE_FIELDS, check_request, run_c
from explain import explain

PORT = int(os.environ.get("C_A2A_PORT", "8103"))
MCP_URL = os.environ.get("FIN_CALC_MCP_URL", "http://127.0.0.1:8202/mcp")
TOOL_RETRIES = 2


class McpTools:
    """透過 fin-calc-mcp 呼叫工具；逾時或失敗自動重試 2 次（HW3 §4.3-06）。"""

    def __init__(self, session: ClientSession):
        self.session = session

    async def call(self, name: str, **args: Any) -> dict[str, Any]:
        last: Exception | None = None
        for _ in range(TOOL_RETRIES + 1):
            try:
                res = await asyncio.wait_for(self.session.call_tool(name, args), timeout=20)
                if res.isError:
                    raise RuntimeError(f"{name}: {res.content[0].text if res.content else 'error'}")
                data = res.structuredContent
                if data is None:
                    data = json.loads(res.content[0].text)
                # FastMCP 對非 dict 回傳會包成 {"result": ...}
                return data.get("result", data) if set(data) == {"result"} else data
            except Exception as e:  # noqa: BLE001
                last = e
        raise RuntimeError(f"工具 {name} 重試 {TOOL_RETRIES} 次仍失敗：{last}")


@asynccontextmanager
async def mcp_tools():
    async with streamablehttp_client(MCP_URL) as (read, write, _):
        async with ClientSession(read, write) as session:
            await session.initialize()
            yield McpTools(session)


def merged_request(context: RequestContext) -> dict[str, Any]:
    """把同一 Task 歷次 user 訊息的 DataPart 合併（input-required 後續送的欄位補進 profile）。"""
    msgs: list[Message] = []
    seen: set[str] = set()
    task = context.current_task
    for m in (task.history if task and task.history else []) + [context.message]:
        if m and m.role.value == "user" and m.message_id not in seen:
            seen.add(m.message_id)
            msgs.append(m)
    req: dict[str, Any] = {}
    for m in msgs:
        for p in m.parts:
            if isinstance(p.root, DataPart):
                data = dict(p.root.data)
                profile = {**req.get("profile", {}), **(data.pop("profile", None) or {})}
                req.update(data)
                req["profile"] = profile
    return req


class AgentCExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = context.current_task
        if not task:
            task = new_task(context.message)
            await event_queue.enqueue_event(task)
        up = TaskUpdater(event_queue, task.id, task.context_id)

        def msg(text: str, data: dict[str, Any] | None = None) -> Message:
            parts = [Part(root=TextPart(text=text))]
            if data is not None:
                parts.append(Part(root=DataPart(data=data)))
            return up.new_agent_message(parts)

        req = merged_request(context)
        # revision 放在 message metadata（HW3 §5.4-01）；沒有就用 DataPart 裡的
        meta_rev = (context.message.metadata or {}).get("revision") if context.message else None
        if meta_rev is not None:
            req["revision"] = meta_rev

        check = check_request(req)
        if check["auth_required"]:
            await up.requires_auth(msg(
                "資金缺口試算需要 Level 2 財務授權，請回 CONSENT 補徵學生同意。",
                {"required_consent_level": 2, "received": req.get("consent_level")}), final=True)
            return
        if check["missing"]:
            labels = [REQUIRED_PROFILE_FIELDS.get(k, k) for k in check["missing"]]
            await up.requires_input(msg(
                "缺少必要欄位：" + "、".join(labels) + "。請於同一 Task 補送。",
                {"missing_fields": check["missing"]}), final=True)
            return

        await up.start_work(msg("已收到任務，開始試算。"))

        async def progress(text: str) -> None:
            await up.update_status(TaskState.working, msg(text))

        try:
            async with mcp_tools() as tools:
                envelope = await run_c(req, tools, progress=progress, explain=explain)
        except Exception as e:  # noqa: BLE001
            envelope = {"plan_id": req.get("plan_id"), "revision": req.get("revision"),
                        "agent": "C", "status": "error", "payload": {"error": str(e)},
                        "assumptions": [], "sources": [], "generated_at": None,
                        "ai_generated": True}
            await up.add_artifact([Part(root=DataPart(data=envelope))], name="c_result")
            await up.failed(msg(f"試算失敗：{e}"))
            return

        await up.add_artifact([Part(root=DataPart(data=envelope))], name="c_result",
                              metadata={"revision": req.get("revision")})
        await up.complete(msg("試算完成。"))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        # 學生撤回授權時 A 會呼叫 tasks/cancel；C 不保存任何資料，直接標 canceled
        task = context.current_task
        if task:
            await TaskUpdater(event_queue, task.id, task.context_id).cancel()


AGENT_CARD = AgentCard(
    name="StudyCFO-FundingAgent-C",
    description="留學財務長 AI 的資金貸款 Agent：總成本、資金缺口、留學貸款配對、還款試算與情境模擬。"
                "所有金額由 fin-calc-mcp 程式計算，不保證核貸。",
    url=f"http://127.0.0.1:{PORT}/",
    version="0.1.0",
    protocol_version="0.3.0",
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["application/json"],
    default_output_modes=["application/json"],
    # TODO 正式版：security_schemes 加 OAuth 2.1（scope a2a:c:invoke）並做 Agent Card 簽章（HW3 表 8）
    skills=[
        AgentSkill(id="compute_gap", name="資金缺口與匯率鎖定試算",
                   description="依 B 的成本 JSON 與 Level 2 財務欄位逐校計算總成本與資金缺口",
                   tags=["finance", "gap"]),
        AgentSkill(id="match_loans", name="留學貸款配對與還款試算",
                   description="依資格篩選貸款、同額比較、先看月付負擔再比總利息，計算寬限期月付、攤還月付與負擔比",
                   tags=["loan", "dsr"]),
        AgentSkill(id="run_scenarios", name="壓力情境模擬",
                   description="匯率 +10%、獎學金落空、利率 +1%、匯率 +10% 且獎學金落空",
                   tags=["scenario"]),
    ],
)


def build_app():
    handler = DefaultRequestHandler(agent_executor=AgentCExecutor(), task_store=InMemoryTaskStore())
    return A2AStarletteApplication(agent_card=AGENT_CARD, http_handler=handler).build()


if __name__ == "__main__":
    uvicorn.run(build_app(), host="127.0.0.1", port=PORT)
