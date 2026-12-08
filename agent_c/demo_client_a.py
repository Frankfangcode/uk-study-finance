"""扮演 A（A2A Client），示範怎麼呼叫 C。用原始 JSON-RPC，方便看清楚協定長相。

  uv run python demo_client_a.py

示範三件事（HW3 圖 15 步驟 4）：
  1. 讀 Agent Card
  2. message/stream 派工；C 缺自備款 → input-required；A 追問後於同一 Task 續送 → completed
  3. 只有 Level 1 授權 → auth-required
"""
import asyncio
import json
import os
import uuid
from pathlib import Path

import httpx

C_URL = os.environ.get("C_URL", "http://127.0.0.1:8103/")
HERE = Path(__file__).parent


def message(data: dict, task_id=None, context_id=None, revision=1) -> dict:
    m = {
        "role": "user",
        "kind": "message",
        "messageId": str(uuid.uuid4()),
        "parts": [{"kind": "data", "data": data}],
        "metadata": {"revision": revision},
    }
    if task_id:
        m["taskId"] = task_id
    if context_id:
        m["contextId"] = context_id
    return m


async def stream(client: httpx.AsyncClient, msg: dict) -> dict:
    """送 message/stream，邊收邊印 SSE 事件，回傳最後狀態。"""
    body = {"jsonrpc": "2.0", "id": str(uuid.uuid4()), "method": "message/stream",
            "params": {"message": msg}}
    final = {}
    async with client.stream("POST", C_URL, json=body, timeout=120) as r:
        async for line in r.aiter_lines():
            if not line.startswith("data:"):
                continue
            ev = json.loads(line[5:])
            if "error" in ev:
                raise RuntimeError(ev["error"])
            res = ev["result"]
            kind = res.get("kind")
            if kind == "task":
                final.update(task_id=res["id"], context_id=res["contextId"])
                print(f"  [task]     id={res['id'][:8]}… contextId={res['contextId']}")
            elif kind == "status-update":
                st = res["status"]
                text = next((p["text"] for p in (st.get("message") or {}).get("parts", [])
                             if p["kind"] == "text"), "")
                print(f"  [status]   {st['state']:<15} {text}")
                final["state"] = st["state"]
            elif kind == "artifact-update":
                final["artifact"] = res["artifact"]["parts"][0]["data"]
                print(f"  [artifact] {res['artifact'].get('name')}")
    return final


async def main():
    async with httpx.AsyncClient() as client:
        card = (await client.get(C_URL + ".well-known/agent-card.json")).json()
        print("Agent Card:", card["name"], "| skills:", [s["id"] for s in card["skills"]])

        print("\n① 派工（故意缺自備款）")
        req = json.loads((HERE / "examples/request_glasgow.json").read_text())
        req.pop("_comment")
        r1 = await stream(client, message(req, context_id=req["plan_id"]))
        assert r1["state"] == "input-required"

        print("\n② A 以 interrupt() 問學生後，於同一 Task 續送自備款")
        r2 = await stream(client, message({"profile": {"own_funds_twd": 300000}},
                                          task_id=r1["task_id"], context_id=r1["context_id"]))
        env = r2["artifact"]
        s = env["payload"]["schools"][0]
        print(f"\n  status={env['status']}  總成本 NT${s['total_cost_twd']:,}  "
              f"缺口 NT${s['gap_twd']:,}  建議貸款 NT${s['loan_amount']:,}")
        for o in s["loans"]:
            d = o["dsr"]["dsr"]
            print(f"  #{o['rank']} {o['name']}〔{o['provider_type']}〕 月付 NT${o['monthly']:,} "
                  f"負擔比 {d:.1%}  學生負擔總利息 NT${o['total_interest_student']:,}")
        for sc in s["scenarios"]:
            print(f"  情境 {sc['label']:<16} 缺口 {sc['gap_twd']:>10,}  月付 {sc['monthly']:>7,}")
        print(f"\n  白話說明（{env['payload'].get('explanation_by')}）：", env["payload"].get("explanation"))

        print("\n③ 只有 Level 1 授權")
        req["consent_level"] = 1
        r3 = await stream(client, message(req, context_id="plan_level1_demo"))
        assert r3["state"] == "auth-required"

        (HERE / "examples/last_result.json").write_text(json.dumps(env, ensure_ascii=False, indent=2))
        print("\n完整 Artifact 已存到 examples/last_result.json")


if __name__ == "__main__":
    asyncio.run(main())
