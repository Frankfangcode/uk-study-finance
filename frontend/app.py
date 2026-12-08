"""留學財務長 AI：整個系統的前端，加上一個「暫代 A」的示範主控。

  uv run python app.py        → 開 http://127.0.0.1:8000

前端只跟這支程式說話（/api/plan）。這支程式照 HW2 A 分頁的狀態機派工：
  INTAKE → CONSENT → PROFILE → RUN_B → RUN_C → RUN_D → AGGREGATE → REVIEW → PRESENT
各 Agent 用 A2A（message/stream）呼叫；沒設定網址的 Agent 改用 mocks.py 的示意資料，
畫面上會標「示意」。等 A 做好，可以把這支換成 A 的 API，前端不用改（見 README 的介面說明）。
"""
import asyncio
import datetime
import json
import os
import uuid
from pathlib import Path
from typing import Any, AsyncIterator

import httpx
import uvicorn
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, StreamingResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from mocks import MOCKS, envelope

HERE = Path(__file__).parent
URLS = {
    "B": os.environ.get("B_URL"),
    "C": os.environ.get("C_URL", "http://127.0.0.1:8103/"),
    "D": os.environ.get("D_URL"),
    "E": os.environ.get("E_URL"),
}
FX_SNAPSHOT_ID = os.environ.get("FX_SNAPSHOT_ID", "fx_20261202_1000")
STAGES = ["INTAKE", "CONSENT", "PROFILE", "RUN_B", "RUN_C", "RUN_D", "AGGREGATE", "REVIEW", "PRESENT"]

# 短期記憶：本次規劃的狀態（像顧問桌上的筆記紙，伺服器重開就清掉）
PLANS: dict[str, dict[str, Any]] = {}


# ───────────────────────── A2A 呼叫 ─────────────────────────

class AgentError(Exception):
    pass


def _text_of(status: dict) -> str:
    parts = (status.get("message") or {}).get("parts", [])
    return "".join(p.get("text", "") for p in parts if p.get("kind") == "text")


def _data_of(status: dict) -> dict:
    for p in (status.get("message") or {}).get("parts", []):
        if p.get("kind") == "data":
            return p["data"]
    return {}


async def a2a_call(url: str, data: dict, *, revision: int, context_id: str,
                   task_id: str | None = None, on_status=None) -> dict:
    """送一則 message/stream，回傳 {state, artifact, task_id, context_id, text, data}。
    連線失敗自動重試 2 次（HW2：逾時或工具失敗自動重試 2 次）。"""
    msg = {"role": "user", "kind": "message", "messageId": str(uuid.uuid4()),
           "parts": [{"kind": "data", "data": data}], "metadata": {"revision": revision},
           "contextId": context_id}
    if task_id:
        msg["taskId"] = task_id
    body = {"jsonrpc": "2.0", "id": str(uuid.uuid4()), "method": "message/stream",
            "params": {"message": msg}}
    last_err: Exception | None = None
    for attempt in range(3):
        out: dict[str, Any] = {"state": None, "artifact": None, "task_id": task_id,
                               "context_id": context_id, "text": "", "data": {}}
        try:
            async with httpx.AsyncClient(timeout=180) as client:
                async with client.stream("POST", url, json=body) as r:
                    r.raise_for_status()
                    async for line in r.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        ev = json.loads(line[5:])
                        if "error" in ev:
                            raise AgentError(ev["error"].get("message", str(ev["error"])))
                        res = ev["result"]
                        kind = res.get("kind")
                        if kind == "task":
                            out["task_id"], out["context_id"] = res["id"], res["contextId"]
                        elif kind == "status-update":
                            st = res["status"]
                            out.update(state=st["state"], text=_text_of(st), data=_data_of(st))
                            out["task_id"] = res.get("taskId", out["task_id"])
                            if on_status:
                                await on_status(st["state"], out["text"])
                        elif kind == "artifact-update":
                            for p in res["artifact"]["parts"]:
                                if p.get("kind") == "data":
                                    out["artifact"] = p["data"]
            return out
        except (httpx.TransportError, httpx.HTTPStatusError) as e:
            last_err = e
            if out["state"] is not None:  # 已經開始處理就不重送，避免重複派工
                break
            await asyncio.sleep(0.5 * (attempt + 1))
    raise AgentError(f"{type(last_err).__name__}: {last_err}")


# ───────────────────────── 主控（暫代 A） ─────────────────────────

FINANCE_LABELS = {"own_funds_twd": "自備款", "family_support_twd": "家庭可支援金額",
                  "degree": "學位別", "family_income_band": "家庭年收入級距",
                  "expected_monthly_income_twd": "預期畢業後月收入"}


def diff_profile(old: dict, new: dict) -> set[str]:
    """依 HW2 A 分頁的重算規則，回傳要重跑的 Agent。"""
    if old["consent"].get("level") != new["consent"].get("level"):
        return {"B", "C", "D", "E"}
    o, n = old["profile"], new["profile"]
    if o.get("academic") != n.get("academic") or o.get("goal") != n.get("goal"):
        return {"B", "C", "D", "E"}
    if (o.get("finance") or {}).get("budget_cap_twd") != (n.get("finance") or {}).get("budget_cap_twd"):
        return {"B", "C", "D", "E"}
    if o.get("finance") != n.get("finance") or o.get("twd_expenses_twd") != n.get("twd_expenses_twd"):
        return {"C", "D", "E"}
    if o.get("status") != n.get("status"):
        return {"D", "E"}
    return set()


def c_request(plan: dict) -> dict:
    p = plan["profile"]
    fin = p.get("finance") or {}
    profile = {k: fin.get(k) for k in ("own_funds_twd", "family_support_twd", "family_income_band",
                                       "expected_monthly_income_twd", "other_unsecured_debt")}
    profile["degree"] = (p.get("goal") or {}).get("degree")
    req = {"plan_id": plan["plan_id"], "revision": plan["revision"],
           "consent_level": plan["consent"].get("level"), "fx_snapshot_id": FX_SNAPSHOT_ID,
           "profile": {k: v for k, v in profile.items() if v not in (None, "")},
           "programs": plan["results"]["B"]["payload"]["programs"]}
    if p.get("twd_expenses_twd") not in (None, ""):
        req["twd_expenses_twd"] = p["twd_expenses_twd"]
    insurance = ((plan["results"].get("D") or {}).get("payload") or {}).get("handoff_to_C") or {}
    if insurance.get("mandatory_insurance_twd") is not None:
        req["handoff_to_C"] = insurance
    return req


def b_request(plan: dict) -> dict:
    p = plan["profile"]
    return {"plan_id": plan["plan_id"], "revision": plan["revision"],
            "academic": p.get("academic"), "goal": p.get("goal"),
            "budget_cap_twd": (p.get("finance") or {}).get("budget_cap_twd")}


def d_request(plan: dict) -> dict:
    c = plan["results"].get("C") or {}
    schools = (c.get("payload") or {}).get("schools", [])
    return {"plan_id": plan["plan_id"], "revision": plan["revision"],
            "status": plan["profile"].get("status"),
            "schools": [{"school_id": s["school_id"], "city": s["city"], "fx": s["fx"],
                         "gap_twd": s["gap_twd"], **s.get("for_D", {})} for s in schools]}


class Run:
    """一次 /api/plan 請求的事件串流。"""

    def __init__(self, plan: dict):
        self.plan = plan
        self.q: asyncio.Queue = asyncio.Queue()

    async def emit(self, **ev):
        await self.q.put(ev)

    async def stage(self, stage: str, state: str, message: str = "", **extra):
        await self.emit(type="stage", stage=stage, state=state, message=message, **extra)

    async def call(self, agent: str, req: dict, stage: str) -> dict:
        plan = self.plan
        url = URLS.get(agent)
        if not url:
            await self.stage(stage, "running", f"{agent} 尚未接上，使用示意資料", source="mock")
            await asyncio.sleep(0.4)
            return MOCKS[agent](plan["plan_id"], plan["revision"], req)

        async def on_status(state, text):
            if text:
                await self.stage(stage, "running", f"{agent}：{text}", source="live")

        res = await a2a_call(url, req, revision=plan["revision"], context_id=plan["plan_id"],
                             on_status=on_status)
        if res["state"] == "completed" and res["artifact"]:
            return res["artifact"]
        raise AgentError(f"{agent} 回傳 {res['state']}：{res['text']}")


async def run_c(run: Run, *, continue_with: dict | None = None) -> bool:
    """跑 C。回傳 True 表示完成；False 表示在等學生補資料。"""
    plan = run.plan

    async def on_status(state, text):
        if text and state == "working":
            await run.stage("RUN_C", "running", f"C：{text}", source="live")

    if continue_with is not None:
        w = plan.pop("waiting")
        res = await a2a_call(URLS["C"], {"profile": continue_with}, revision=plan["revision"],
                             context_id=w["context_id"], task_id=w["task_id"], on_status=on_status)
    else:
        await run.stage("RUN_C", "running", "派工給 C（資金貸款）", source="live")
        res = await a2a_call(URLS["C"], c_request(plan), revision=plan["revision"],
                             context_id=plan["plan_id"], on_status=on_status)

    if res["state"] == "input-required":
        fields = res["data"].get("missing_fields", [])
        plan["waiting"] = {"stage": "RUN_C", "task_id": res["task_id"],
                           "context_id": res["context_id"], "fields": fields}
        await run.stage("RUN_C", "waiting", f"C：{res['text']}", source="live")
        await run.emit(type="ask", agent="C", message=res["text"],
                       fields=[{"key": f, "label": FINANCE_LABELS.get(f, f)} for f in fields])
        return False
    if res["state"] == "auth-required":
        raise AgentError(f"C 需要更高授權：{res['text']}")
    if res["state"] != "completed" or not res["artifact"]:
        raise AgentError(f"C 回傳 {res['state']}：{res['text']}")
    plan["results"]["C"] = res["artifact"]
    await run.emit(type="result", agent="C", source="live", envelope=res["artifact"])
    s = res["artifact"]["payload"]["schools"]
    await run.stage("RUN_C", "done", f"完成 {len(s)} 所學校的缺口與貸款試算", source="live")
    return True


async def orchestrate(run: Run, rerun: set[str], *, resume: dict | None = None):
    plan = run.plan
    rev = plan["revision"]
    level = int(plan["consent"].get("level") or 0)
    src = lambda a: "live" if URLS.get(a) else "mock"  # noqa: E731

    if resume is None:
        await run.emit(type="plan", plan_id=plan["plan_id"], revision=rev)
        await run.stage("INTAKE", "done", f"plan_id {plan['plan_id']}，第 {rev} 版")
        # CONSENT
        if level < 1:
            await run.stage("CONSENT", "error", "未取得授權：只能提供公開資訊，不建立畫像、不派工")
            for s in STAGES[2:]:
                await run.stage(s, "skipped")
            await run.emit(type="done", ok=False, reason="no_consent")
            return
        await run.stage("CONSENT", "done",
                        "Level 2 財務授權" if level >= 2 else "只有 Level 1：可以選校，不做資金試算")
        # PROFILE
        goal = plan["profile"].get("goal") or {}
        missing = [n for k, n in (("countries", "目標國家"), ("degree", "學位別"), ("field_tags", "領域"))
                   if not goal.get(k)]
        if missing:
            await run.stage("PROFILE", "error", "缺少：" + "、".join(missing))
            await run.emit(type="done", ok=False, reason="profile_incomplete")
            return
        await run.stage("PROFILE", "done", "畫像完整，依授權分配欄位給各 Agent")
        await run.emit(type="rerun", agents=sorted(rerun), revision=rev)

        # RUN_B
        if "B" in rerun or "B" not in plan["results"]:
            try:
                plan["results"]["B"] = await run.call("B", b_request(plan), "RUN_B")
                await run.emit(type="result", agent="B", source=src("B"), envelope=plan["results"]["B"])
                n = len(plan["results"]["B"]["payload"]["programs"])
                await run.stage("RUN_B", "done", f"候選學程 {n} 個", source=src("B"))
            except Exception as e:
                await run.stage("RUN_B", "error", f"暫時無法提供：{e}")
                for s in STAGES[4:]:
                    await run.stage(s, "skipped")
                await run.emit(type="done", ok=False, reason="b_failed")
                return
        else:
            await run.stage("RUN_B", "reused", f"條件沒變，沿用上一版選校結果", source=src("B"))

    # RUN_C
    c_ok = False
    if level < 2:
        plan["results"].pop("C", None)
        await run.stage("RUN_C", "skipped", "需要 Level 2 財務授權才能試算")
    elif resume is not None or "C" in rerun or "C" not in plan["results"]:
        try:
            done = await run_c(run, continue_with=resume)
            if not done:
                await run.emit(type="paused")
                return
            c_ok = True
        except Exception as e:
            plan["results"].pop("C", None)
            await run.stage("RUN_C", "error", f"暫時無法提供：{e}", source="live")
    else:
        c_ok = True
        await run.stage("RUN_C", "reused", "條件沒變，沿用上一版試算", source="live")

    # RUN_D
    if not c_ok:
        plan["results"].pop("D", None)
        await run.stage("RUN_D", "skipped", "C 沒有結果，D 無法依缺口試算")
    elif resume is not None or "D" in rerun or "D" not in plan["results"]:
        try:
            plan["results"]["D"] = await run.call("D", d_request(plan), "RUN_D")
            await run.emit(type="result", agent="D", source=src("D"), envelope=plan["results"]["D"])
            await run.stage("RUN_D", "done", "匯款、支付工具、保險比較完成", source=src("D"))
            ins = (plan["results"]["D"]["payload"].get("handoff_to_C") or {}).get("mandatory_insurance_twd")
            if ins is not None:
                await run.stage("RUN_C", "running", f"D 回傳學校強制保險費 NT${ins:,}，C 補算")
                await run_c(run)
        except Exception as e:
            plan["results"].pop("D", None)
            await run.stage("RUN_D", "error", f"暫時無法提供：{e}", source=src("D"))
    else:
        await run.stage("RUN_D", "reused", "條件沒變，沿用上一版比較", source=src("D"))

    # AGGREGATE
    report = {k: plan["results"][k] for k in ("B", "C", "D") if k in plan["results"]}
    await run.stage("AGGREGATE", "done", "合併 " + "、".join(report) + " 的結果，只引用各 Agent 的數字")

    # REVIEW（E 失效一律不放行）
    try:
        e_env = await run.call("E", {"plan_id": plan["plan_id"], "revision": rev,
                                     "consent": plan["consent"], "report": report}, "REVIEW")
    except Exception as e:
        await run.stage("REVIEW", "error", f"E 無法審查，依 fail-closed 不放行：{e}")
        await run.stage("PRESENT", "skipped")
        await run.emit(type="done", ok=False, reason="review_failed")
        return
    plan["results"]["E"] = e_env
    status = e_env["payload"].get("review_status")
    await run.emit(type="result", agent="E", source=src("E"), envelope=e_env)
    if status != "PASS":
        await run.stage("REVIEW", "error", f"E 判定 {status}，不呈現", source=src("E"))
        await run.stage("PRESENT", "skipped", "請洽真人專員" if status == "BLOCK" else "")
        await run.emit(type="done", ok=False, reason=status)
        return
    await run.stage("REVIEW", "done", f"E 判定 PASS（audit_log_id {e_env['payload'].get('audit_log_id')}）",
                    source=src("E"))
    await run.stage("PRESENT", "done", "加上 E 要求的揭露，呈現給學生")
    await run.emit(type="done", ok=True, revision=rev)


def sse(run: Run, task_coro) -> StreamingResponse:
    async def gen() -> AsyncIterator[bytes]:
        async def worker():
            try:
                await task_coro
            except Exception as e:  # 不讓單一錯誤卡住整個串流
                await run.emit(type="done", ok=False, reason=f"{type(e).__name__}: {e}")
            finally:
                await run.q.put(None)

        t = asyncio.create_task(worker())
        try:
            while (ev := await run.q.get()) is not None:
                yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n".encode()
        finally:
            t.cancel()

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache"})


# ───────────────────────── HTTP 路由 ─────────────────────────

async def api_plan(request: Request):
    """新規劃或改條件。body：{plan_id?, consent:{level, marketing, offshore}, profile:{...}}"""
    body = await request.json()
    plan = PLANS.get(body.get("plan_id") or "")
    if plan is None:
        plan_id = "plan_" + datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        plan = {"plan_id": plan_id, "revision": 1, "consent": body["consent"],
                "profile": body["profile"], "results": {}}
        PLANS[plan_id] = plan
        rerun = {"B", "C", "D", "E"}
    else:
        rerun = diff_profile(plan, body)
        plan.pop("waiting", None)
        plan["revision"] += 1
        plan["consent"], plan["profile"] = body["consent"], body["profile"]
        if not rerun:
            rerun = {"E"}  # 沒改條件也重新審一次，確保呈現的內容帶最新的 PASS
    run = Run(plan)
    return sse(run, orchestrate(run, rerun))


async def api_answer(request: Request):
    """學生回答 C 的追問，於同一個 Task 續送。body：{plan_id, answers:{欄位: 值}}"""
    body = await request.json()
    plan = PLANS.get(body.get("plan_id") or "")
    if not plan or not plan.get("waiting"):
        return JSONResponse({"error": "這份規劃目前沒有在等待補資料"}, status_code=409)
    answers = body.get("answers") or {}
    plan["profile"].setdefault("finance", {}).update(
        {k: v for k, v in answers.items() if k != "degree"})
    if "degree" in answers:
        plan["profile"].setdefault("goal", {})["degree"] = answers["degree"]
    run = Run(plan)
    return sse(run, orchestrate(run, {"C", "D", "E"}, resume=answers))


async def api_agents(request: Request):
    return JSONResponse({a: {"url": u, "mode": "live" if u else "mock"} for a, u in URLS.items()}
                        | {"fx_snapshot_id": FX_SNAPSHOT_ID})


async def index(request: Request):
    return FileResponse(HERE / "static" / "index.html")


app = Starlette(routes=[
    Route("/", index),
    Route("/api/plan", api_plan, methods=["POST"]),
    Route("/api/answer", api_answer, methods=["POST"]),
    Route("/api/agents", api_agents),
    Mount("/static", StaticFiles(directory=HERE / "static"), name="static"),
])

if __name__ == "__main__":
    port = int(os.environ.get("FRONTEND_PORT", "8000"))
    print(f"留學財務長 AI 前端：http://127.0.0.1:{port}")
    for a, u in URLS.items():
        print(f"  Agent {a}: {u or '未設定 → 示意資料'}")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
