"""第 7 步：白話說明。

規則（HW2 C 分頁 §三-7、(5) 防錯）：
  - 模型只能引用計算結果裡的數字；說明中出現的每個數字都要能在結果中找到，否則重寫
  - 不得保證核貸或承諾利率（R-03）、不推薦特定銀行（R-08）
  - 重寫 2 次仍不通過，或沒有 API 金鑰／呼叫失敗 → 改用固定版型（數字直接取自結果）

用哪個模型（環境變數 C_LLM）：
  auto（預設） 有 GEMINI_API_KEY／GOOGLE_API_KEY 就用 Gemini，否則用 Claude
  gemini       Google Gemini（C_GEMINI_MODEL，預設 gemini-3.8-flash）
  claude       Anthropic Claude（C_CLAUDE_MODEL，預設 claude-opus-5-5）
C_EXPLAIN=template 則完全不呼叫模型。
對應 HW2 C 分頁 (5) Model：主模型異常時切換同級模型，工具與格式不變。
"""
from __future__ import annotations

import json
import os
import re
from typing import Any

CLAUDE_MODEL = os.environ.get("C_CLAUDE_MODEL", os.environ.get("C_MODEL", "claude-opus-5-5"))
GEMINI_MODEL = os.environ.get("C_GEMINI_MODEL", "gemini-3.8-flash")
BANNED = ["一定", "保證", "絕對", "穩過", "肯定能", "必定", "推薦你", "建議你選", "最划算"]

SYSTEM = """你是「留學柴務長」的資金貸款 Agent（C），負責把試算結果寫成給台灣大學生看的白話說明。

規則：
1. 只能使用 <results> 裡出現的數字，不可自行計算、四捨五入成新數字或估算任何新數字。
2. 貸款一律寫「可能符合條件」，不得保證核貸、不得承諾利率；提到利率時說明是試算值、以銀行公告為準。
3. 不推薦特定銀行或方案，只說明排序依據（同額比較，先看月付負擔，再比總利息）。
4. 依序說明：總成本、資金缺口、建議貸款額、攤還月付與負擔比、最需要注意的情境、結匯申報提醒。
5. 繁體中文，200 字以內，不用標題與條列。
6. 金額一律三位一撇並加 NT$，例如 NT$2,251,480；百分比照原樣寫，例如 18.3%。
7. 每校的 loan_amount 是建議貸款；loans 裡各方案的 loan_amount 是同額比較用的金額，可能比建議貸款少。
   寫月付時要寫明是借多少錢的月付，不可以把比較金額的月付寫成建議貸款的月付。
   方案的 shortfall_twd 大於 0 時，要寫出該方案最多可借 max_loan_amount、還差 shortfall_twd 需另行籌措。"""


def format_amounts(text: str) -> str:
    """金額補上三位一撇：「NT$2251480」「2251480 元」→ 2,251,480。年份等其他數字不動。"""
    def comma(m: re.Match) -> str:
        return f"{int(m.group('n')):,}"
    text = re.sub(r"(?<=NT\$)\s*(?P<n>\d{4,})(?![\d.,])", comma, text)
    return re.sub(r"(?<![\d.,$])(?P<n>\d{4,})(?=\s*元)", comma, text)


def _numbers_in(obj: Any, out: set[str]) -> None:
    if isinstance(obj, bool) or obj is None:
        return
    if isinstance(obj, (int, float)):
        v = float(obj)
        for x in (v, v * 100, v / 10000, v / 12):  # 原值、百分比、萬元、年
            r1 = round(x, 1)
            out.add(f"{r1:g}")
            out.add(f"{round(x):d}")
        return
    if isinstance(obj, dict):
        for v in obj.values():
            _numbers_in(v, out)
    elif isinstance(obj, list):
        for v in obj:
            _numbers_in(v, out)
    elif isinstance(obj, str):
        for m in re.findall(r"\d[\d,]*\.?\d*", obj):
            _numbers_in(float(m.replace(",", "").rstrip(".")), out)


# 常見的規則性數字（法規門檻、情境幅度），不是計算結果但允許出現
ALLOWED_CONSTANTS = {"1", "2", "3", "5", "10", "20", "22", "30", "50", "100", "114", "120", "200"}


def check_text(text: str, payload: dict[str, Any]) -> list[str]:
    """回傳問題清單；空清單代表通過。"""
    problems = [f"含禁用語「{w}」" for w in BANNED if w in text]
    allowed: set[str] = set(ALLOWED_CONSTANTS)
    _numbers_in(payload, allowed)
    for m in re.findall(r"\d[\d,]*(?:\.\d+)?", text):
        n = m.replace(",", "")
        if n in allowed or f"{float(n):g}" in allowed:
            continue
        problems.append(f"數字 {m} 不在計算結果中")
    return problems


def template_explanation(payload: dict[str, Any]) -> str:
    """固定版型：不經模型，數字直接取自結果。"""
    parts = []
    for s in payload["schools"]:
        if s["status"] != "ok":
            parts.append(f"{s['school_id']}：{s.get('note', '資料不足')}。")
            continue
        name = s.get("university") or s["school_id"]
        t = f"{name} 總成本約 NT${s['total_cost_twd']:,}（含 5% 預備金）"
        if s["gap_twd"] <= 0:
            t += f"，現有資金足夠，尚有 NT${s['surplus_twd']:,} 餘裕，不需貸款。"
        else:
            t += f"，資金缺口 NT${s['gap_twd']:,}，建議貸款 NT${s['loan_amount']:,}。"
            if s["loans"]:
                o = s["loans"][0]
                d = o["dsr"]
                t += (f"各方案都以同樣的 NT${o['loan_amount']:,} 比較，先看月付負擔再比總利息，"
                      f"排第一的是{o['name']}（可能符合條件），"
                      f"借 NT${o['loan_amount']:,} 的攤還月付約 NT${o['monthly']:,}")
                t += f"，負擔比 {d['dsr']*100:.1f}%。" if d["dsr"] is not None else f"；{d['note']}。"
                if o["loan_amount"] < s["loan_amount"]:
                    t += "比較金額低於建議貸款，實際借更多時月付會更高。"
                if o["shortfall_twd"] > 0:
                    t += (f"{o['name']}最多可借 NT${o['max_loan_amount']:,}，"
                          f"只靠它還差 NT${o['shortfall_twd']:,}，需另行籌措。")
            worst = max(s["scenarios"], key=lambda x: x["gap_twd"])
            t += f"若{worst['label']}，缺口會變成 NT${worst['gap_twd']:,}。"
        if s["fx_settlement"]["needs_declaration"]:
            t += (f"學費結匯約 NT${s['fx_settlement']['suggested_amount_twd']:,}，"
                  "超過 50 萬元需填申報書。")
        parts.append(t)
    parts.append("利率與匯率皆為試算值，實際以銀行公告為準。")
    return "".join(parts)


class _Refused(Exception):
    pass


async def _ask_claude(history: list[dict[str, str]]) -> tuple[str, bool]:
    """回傳 (文字, 是否完整寫完)。"""
    import anthropic
    client = anthropic.AsyncAnthropic()
    resp = await client.beta.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=8000,
        system=SYSTEM,
        output_config={"effort": "low"},
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=history,
    )
    if resp.stop_reason == "refusal":
        raise _Refused()
    text = "".join(b.text for b in resp.content if b.type == "text").strip()
    return text, resp.stop_reason == "end_turn"


async def _ask_gemini(history: list[dict[str, str]]) -> tuple[str, bool]:
    """回傳 (文字, 是否完整寫完)。"""
    from google import genai
    from google.genai import types
    client = genai.Client()  # 讀 GEMINI_API_KEY 或 GOOGLE_API_KEY
    contents = [
        types.Content(role="model" if h["role"] == "assistant" else "user",
                      parts=[types.Part(text=h["content"])])
        for h in history
    ]
    resp = await client.aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM,
            temperature=0,
            # 思考用的 token 也算在上限內，上限太小會寫到一半被截斷
            max_output_tokens=8000,
            thinking_config=types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW),
        ),
    )
    if not resp.text:
        raise _Refused()
    finish = resp.candidates[0].finish_reason if resp.candidates else None
    return resp.text.strip(), finish == types.FinishReason.STOP


def pick_provider() -> str:
    choice = os.environ.get("C_LLM", "auto").lower()
    if choice in ("claude", "gemini"):
        return choice
    return "gemini" if (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")) else "claude"


async def explain(payload: dict[str, Any]) -> dict[str, str]:
    """回傳 {"text": 說明, "by": 由誰產生}。"by" 寫進結果，讓 E 與稽核知道是哪個模型寫的。"""
    if os.environ.get("C_EXPLAIN") == "template":  # 不呼叫模型（測試、離線 Demo）
        return {"text": template_explanation(payload), "by": "template"}

    provider = pick_provider()
    ask, model = (_ask_gemini, GEMINI_MODEL) if provider == "gemini" else (_ask_claude, CLAUDE_MODEL)
    results = json.dumps(payload, ensure_ascii=False)
    history = [{"role": "user", "content": f"<results>\n{results}\n</results>\n請寫白話說明。"}]
    last_problems: list[str] = []
    for _ in range(3):  # 第 1 次 + 重寫 2 次
        try:
            text, complete = await ask(history)
        except Exception as e:  # noqa: BLE001  沒金鑰、網路錯誤、拒答 → 固定版型
            return {"text": template_explanation(payload),
                    "by": f"template（{provider} 呼叫失敗：{type(e).__name__}）"}
        last_problems = check_text(text, payload)
        if not complete:
            last_problems.append("說明沒有寫完（輸出被截斷），請寫得更精簡並完整結尾")
        if not last_problems:
            return {"text": format_amounts(text), "by": model}
        history += [
            {"role": "assistant", "content": text},
            {"role": "user", "content": "請修正以下問題後重寫：" + "；".join(last_problems)},
        ]
    return {"text": template_explanation(payload),
            "by": f"template（{model} 重寫 2 次仍未通過檢查：{'；'.join(last_problems)}）"}
