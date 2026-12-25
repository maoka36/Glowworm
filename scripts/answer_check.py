#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
答案核对：让 AI 不看答案重做一遍，由程序比对，把结果写进题目的 review 字段。

review 带着题目内容的指纹：题干、选项或答案改过之后，旧的「已核对」自动失效；
生成课程的 AI 直接写进 JSON 的 review 没有正确指纹，也不会被当成已核对。
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List

import core_pack as cp

OK, CONFLICT, COMPARE, NONE = "ok", "conflict", "compare", "none"


def _norm(text: Any) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()


def _option_text(raw: Any) -> str:
    return _norm(re.sub(r"^\s*[a-zA-Z][.、:：)）．]\s*", "", str(raw)))


def fingerprint(q: Dict[str, Any]) -> str:
    """只看内容：选项按文字排序，导入时打乱顺序不影响结果。"""
    options = [_option_text(o) for o in q.get("options") or []]
    answer: Any = _norm(q.get("answer"))
    if options:
        letters = cp._choice_letters(q, answer)
        picked = [options[ord(c) - 97] for c in letters if c.isalpha() and 0 <= ord(c) - 97 < len(options)] if len(letters) <= len(options) else []
        answer = sorted(picked) or answer
    payload = [_norm(q.get("stem")), sorted(options), answer]
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False).encode("utf-8")).hexdigest()[:16]


def state_of(q: Dict[str, Any]) -> str:
    review = q.get("review")
    if not isinstance(review, dict) or review.get("sig") != fingerprint(q):
        return NONE
    return review.get("state") if review.get("state") in (OK, CONFLICT, COMPARE) else NONE


def _questions(spec: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [q for bank in ("questions", "final_questions") for q in spec.get(bank) or [] if isinstance(q, dict) and q.get("id")]


def summary(spec: Dict[str, Any]) -> Dict[str, int]:
    states = [state_of(q) for q in _questions(spec)]
    return {"total": len(states), "ok": states.count(OK), "conflict": states.count(CONFLICT) + states.count(COMPARE), "none": states.count(NONE)}


def sheet(spec: Dict[str, Any], limit: int = 30) -> Dict[str, Any]:
    """待核对的题，不含答案和解析。"""
    todo = [q for q in _questions(spec) if state_of(q) == NONE]
    rows = []
    for q in todo[:limit]:
        row = {"id": q["id"], "type": q.get("type"), "stem": q.get("stem")}
        for key in ("options", "passage", "image", "word_bank"):
            if q.get(key):
                row[key] = q[key]
        if q.get("blanks"):
            row["blanks"] = len(q["blanks"])
        rows.append(row)
    return {"questions": rows, "left_after_this": max(0, len(todo) - len(rows)), "summary": summary(spec)}


def disputes(spec: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [{
        "id": q["id"], "stem": q.get("stem"), "state": state_of(q), "redo_answer": q["review"].get("redo", ""),
        "stored_answer": q.get("answer"), "rubric": q.get("rubric") or [], "explanation": q.get("explanation") or "",
    } for q in _questions(spec) if state_of(q) in (CONFLICT, COMPARE)]


def submit(spec: Dict[str, Any], answers: Dict[str, Any], day: str) -> Dict[str, Any]:
    """answers 的值：重做的答案；或对有分歧的题给出 {"same": true/false, "why": "..."}。"""
    by_id = {str(q["id"]): q for q in _questions(spec)}
    rejected = {}
    for qid, value in answers.items():
        q = by_id.get(str(qid))
        if q is None:
            rejected[str(qid)] = "没有这道题"
            continue
        old = q.get("review") or {}
        if isinstance(value, dict):
            if state_of(q) not in (CONFLICT, COMPARE):
                rejected[str(qid)] = "先提交重做的答案，再判断是否等价"
            elif not isinstance(value.get("same"), bool) or not _norm(value.get("why")):
                rejected[str(qid)] = "要写 same（true / false）和 why（理由）"
            else:
                q["review"] = {**old, "state": OK if value["same"] else CONFLICT, "how": "equivalent", "why": _norm(value["why"])[:200], "day": day}
            continue
        redo = _norm(value)
        if not redo:
            rejected[str(qid)] = "答案是空的"
            continue
        same = cp.matches_answer(q, redo, tolerant=False)
        # 简答不能逐字比对，先记下来，再按意思判断
        state = OK if same else COMPARE if q.get("type") == "short" else CONFLICT
        q["review"] = {"state": state, "how": "redo", "redo": redo[:600], "day": day, "sig": fingerprint(q)}
    return {"summary": summary(spec), "disputes": disputes(spec), "rejected": rejected}
