#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
学习闭环的纯逻辑：间隔回炉、出题顺序、作答记录与撤销、掌握度、今日任务。

本模块不读写文件、不依赖服务；时间由调用方以 now 传入，便于测试。
作答证据保存在 progress["q_stats"][题目 id]，错题队列保存在 progress["review_queue"]。
"""

from __future__ import annotations

import copy
import math
import re
import time
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

DEFAULT_INTERVALS_MIN = (10, 1440, 4320)  # 10 分钟 -> 1 天 -> 3 天 -> 出炉
NEW_PER_DAY_WITHOUT_EXAM = 10
NEW_PER_DAY_CAP = 40
MASTERY_LABELS = {
    "new": "未开始",
    "learning": "学习中",
    "familiar": "初步掌握",
    "solid": "稳固",
    "fading": "该复习了",
}
_UNDOABLE_TOPIC_KEYS = (
    "practiced_count", "correct_count", "answered_qids", "weak_flag",
    "last_error_spot", "last_practiced_at", "recent_results", "chapter_streak",
)


# ---------------------------------------------------------------- 时间与间隔

def _day(ts: float) -> str:
    return datetime.fromtimestamp(ts).strftime("%Y-%m-%d")


def _stamp(ts: float) -> str:
    return datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M:%S")


def days_until(exam_date: str, now: float) -> Optional[int]:
    """距考试天数；未设置、格式错误或已考完都返回 None。"""
    try:
        exam = datetime.strptime(str(exam_date or "")[:10], "%Y-%m-%d").date()
    except ValueError:
        return None
    left = (exam - datetime.fromtimestamp(now).date()).days
    return left if left >= 0 else None


def intervals_for(exam_date: str, now: float) -> tuple:
    """离考试越近间隔越短；时间充裕时多加一次 7 天后的检验。"""
    left = days_until(exam_date, now)
    if left is None:
        return DEFAULT_INTERVALS_MIN
    if left == 0:
        return (10, 60, 180)
    if left <= 2:
        return (10, 240, 720)
    if left <= 5:
        return (10, 720, 1440)
    if left <= 14:
        return DEFAULT_INTERVALS_MIN
    return DEFAULT_INTERVALS_MIN + (10080,)


def due_at(item: Dict[str, Any], exam_date: str, now: float) -> float:
    """按当前考试日期动态计算到期时间，中途修改考试日也会立即生效。"""
    base = item.get("scheduled_ts")
    if base is None:  # 兼容旧存档：由到期时间倒推安排时间
        base = float(item.get("next_due_ts") or 0) - float(item.get("interval_min") or 0) * 60
    base = float(base)
    steps = intervals_for(exam_date, now)
    stage = max(0, min(int(item.get("stage") or 0), len(steps) - 1))
    due = base + steps[stage] * 60
    left = days_until(exam_date, now)
    if left:
        # 至少在考前一晚 20:00 前再见一次
        exam = datetime.strptime(str(exam_date)[:10], "%Y-%m-%d")
        eve = (exam - timedelta(hours=4)).timestamp()
        if due > eve > base + steps[0] * 60:
            due = eve
    return due


# ---------------------------------------------------------------- 错题回炉

def _find(queue: List[Dict[str, Any]], qid: str) -> int:
    return next((i for i, x in enumerate(queue) if str(x.get("qid")) == qid), -1)


def update_review_queue(
    progress: Dict[str, Any], question: Dict[str, Any], topic_title: str, ok: bool,
    error_spot: str = "", *, aided: bool = False, exam_date: str = "", now: Optional[float] = None,
) -> str:
    """更新错题队列，返回 added / reset / advanced / graduated / held / none。

    只有到期后、不看提示答对才会升级；没到期或看过提示的答对不算证据。
    """
    now = time.time() if now is None else now
    queue = list(progress.get("review_queue") or [])
    qid = str(question.get("id") or "").strip()
    if not qid:
        return "none"
    idx = _find(queue, qid)
    steps = intervals_for(exam_date, now)

    def schedule(item: Dict[str, Any], stage: int) -> Dict[str, Any]:
        item.update({"stage": stage, "interval_min": steps[stage], "scheduled_ts": now, "updated_at": _stamp(now)})
        item["next_due_ts"] = due_at(item, exam_date, now)
        return item

    if not ok:
        old = queue.pop(idx) if idx >= 0 else {}
        queue.insert(0, schedule({
            "qid": qid,
            "topic_id": str(question.get("topic_id") or ""),
            "topic_title": str(topic_title or ""),
            "stem": str(question.get("stem") or "")[:140],
            "wrong_count": int(old.get("wrong_count") or 0) + 1,
            "last_error": str(error_spot or "")[:180],
        }, 0))
        outcome = "reset" if old else "added"
    elif idx < 0:
        return "none"
    elif now < due_at(queue[idx], exam_date, now):
        return "held"
    elif aided:
        queue[idx] = schedule(dict(queue[idx]), min(int(queue[idx].get("stage") or 0), len(steps) - 1))
        outcome = "held"
    else:
        stage = int(queue[idx].get("stage") or 0) + 1
        if stage >= len(steps):
            queue.pop(idx)
            outcome = "graduated"
        else:
            queue[idx] = schedule(dict(queue[idx]), stage)
            outcome = "advanced"
    progress["review_queue"] = queue[:300]
    return outcome


def build_due_reviews(
    progress: Dict[str, Any], spec: Dict[str, Any], exam_date: str = "", now: Optional[float] = None,
) -> Dict[str, Any]:
    now = time.time() if now is None else now
    known = {
        str(q.get("id")) for q in (spec.get("questions") or []) + (spec.get("final_questions") or [])
        if isinstance(q, dict) and q.get("id")
    }
    items = []
    for item in progress.get("review_queue") or []:
        if str(item.get("qid") or "") not in known:
            continue
        due = due_at(item, exam_date, now)
        items.append({
            **item,
            "next_due_ts": due,
            "is_due": now >= due,
            "remaining_min": 0 if now >= due else max(1, math.ceil((due - now) / 60)),
        })
    items.sort(key=lambda x: x["next_due_ts"])
    return {"due_count": sum(x["is_due"] for x in items), "total_count": len(items), "items": items}


def wait_label(minutes: int) -> str:
    if minutes < 60:
        return f"{minutes} 分钟"
    if minutes < 1440:
        return f"{math.ceil(minutes / 60)} 小时"
    return f"{math.ceil(minutes / 1440)} 天"


# ---------------------------------------------------------------- 作答记录

def record_attempt(
    progress: Dict[str, Any], question: Dict[str, Any], topic_title: str, ok: bool,
    error_spot: str = "", *, aided: bool = False, exam_date: str = "", now: Optional[float] = None,
) -> Dict[str, Any]:
    """记录一次作答，返回 {"outcome", "undo"}。undo 可交给 undo_attempt 撤销。"""
    now = time.time() if now is None else now
    qid = str(question.get("id") or "")
    tid = str(question.get("topic_id") or "")
    topic = (progress.get("topics") or {}).get(tid)
    stats = progress.setdefault("q_stats", {})
    undo = {
        "qid": qid,
        "topic_id": tid,
        "ok": ok,
        "stat": copy.deepcopy(stats.get(qid)),
        "review_queue": copy.deepcopy(progress.get("review_queue") or []),
        "recent_results": list(progress.get("recent_results") or []),
        "topic": copy.deepcopy({k: topic[k] for k in _UNDOABLE_TOPIC_KEYS if k in topic}) if topic is not None else None,
    }

    outcome = update_review_queue(
        progress, question, topic_title, ok, error_spot, aided=aided, exam_date=exam_date, now=now)

    today = _day(now)
    st = stats.setdefault(qid, {"attempts": 0, "correct": 0, "first_day": today, "ok_days": []})
    st["attempts"] += 1
    st["correct"] += int(ok)
    st.update({"last_ok": ok, "last_aided": aided, "last_ts": now})
    if ok and not aided and today not in st["ok_days"]:
        st["ok_days"] = (st["ok_days"] + [today])[-10:]
    if outcome in ("advanced", "graduated", "reset"):
        st["review_day"] = today

    progress["recent_results"] = (list(progress.get("recent_results") or []) + [ok])[-12:]
    if topic is not None:
        topic["practiced_count"] = int(topic.get("practiced_count") or 0) + 1
        topic["correct_count"] = int(topic.get("correct_count") or 0) + int(ok)
        topic["last_practiced_at"] = _stamp(now)
        topic["recent_results"] = (list(topic.get("recent_results") or []) + [ok and not aided])[-12:]
        if qid and qid not in topic.setdefault("answered_qids", []):
            topic["answered_qids"].append(qid)
        # 薄弱标记看是否还有没救回来的错题，不因下一题碰巧答对而消失
        topic["weak_flag"] = any(
            x.get("topic_id") == tid and int(x.get("stage") or 0) == 0 for x in progress.get("review_queue") or [])
        if not ok:
            topic["last_error_spot"] = error_spot
    return {"outcome": outcome, "undo": undo}


def undo_attempt(progress: Dict[str, Any], undo: Dict[str, Any]) -> None:
    """撤销最近一次作答，用于 Agent 更正判定，避免同一次作答被记两遍。"""
    if undo.get("stat") is None:
        progress.setdefault("q_stats", {}).pop(undo["qid"], None)
    else:
        progress["q_stats"][undo["qid"]] = copy.deepcopy(undo["stat"])
    progress["review_queue"] = copy.deepcopy(undo["review_queue"])
    progress["recent_results"] = list(undo["recent_results"])
    topic = (progress.get("topics") or {}).get(undo["topic_id"])
    if topic is not None and undo.get("topic") is not None:
        for key in _UNDOABLE_TOPIC_KEYS:
            topic.pop(key, None)
        topic.update(copy.deepcopy(undo["topic"]))


# ---------------------------------------------------------------- 出题顺序

def question_priority(progress: Dict[str, Any], question: Dict[str, Any], due_ids: set) -> int:
    """0 到期错题 → 1 没做过 → 2 上次靠提示答对 → 3 还没到期的错题 → 4 已独立答对。"""
    qid = str(question.get("id") or "")
    if qid in due_ids:
        return 0
    topic = (progress.get("topics") or {}).get(str(question.get("topic_id") or "")) or {}
    st = (progress.get("q_stats") or {}).get(qid)
    if not st and qid not in (topic.get("answered_qids") or []):
        return 1
    if _find(list(progress.get("review_queue") or []), qid) >= 0:
        return 3
    return 2 if st and st.get("last_aided") else 4


def pick_next(
    progress: Dict[str, Any], questions: List[Dict[str, Any]], due_ids: set,
    current_id: str = "", skipped: Optional[List[str]] = None,
) -> Optional[Dict[str, Any]]:
    """从当前题往后轮转，取优先级最高的一题；刚跳过的题排到最后。"""
    if not questions:
        return None
    idx = next((i for i, q in enumerate(questions) if str(q.get("id")) == current_id), -1)
    rotated = questions[idx + 1:] + questions[:idx + 1] if idx >= 0 else list(questions)
    others = [q for q in rotated if str(q.get("id")) != current_id] or rotated
    skip = set(skipped or [])
    return min(others, key=lambda q: question_priority(progress, q, due_ids) + (10 if str(q.get("id")) in skip else 0))


# ---------------------------------------------------------------- 掌握度

def topic_mastery(
    progress: Dict[str, Any], topic: Dict[str, Any], questions: List[Dict[str, Any]],
    due_ids: set, exam_date: str = "", now: Optional[float] = None,
) -> Dict[str, Any]:
    """只看证据：独立答对、隔天仍答对、错题是否清掉、是否讲得清楚。"""
    now = time.time() if now is None else now
    tid = topic.get("id")
    stats = progress.get("q_stats") or {}
    qs = [str(q.get("id")) for q in questions if q.get("topic_id") == tid]
    seen = [stats[q] for q in qs if q in stats]
    solo = sum(1 for s in seen if s.get("last_ok") and not s.get("last_aided"))
    delayed = sum(1 for s in seen if len(s.get("ok_days") or []) and s["ok_days"][-1] > s.get("first_day", ""))
    pending = [x for x in progress.get("review_queue") or [] if x.get("topic_id") == tid]
    taught = bool(((progress.get("topics") or {}).get(tid) or {}).get("teach_ai_passed"))

    familiar = bool(seen) and solo >= 0.8 * len(seen) and len(seen) >= 0.6 * len(qs)
    if not seen:
        level = "learning" if taught else "new"
    elif familiar:
        solid = taught and not pending and delayed >= min(2, len(qs))
        level = "solid" if solid else "familiar"
        left = days_until(exam_date, now)
        stale_days = 3 if left is not None and left <= 7 else 7
        stale = now - max(float(s.get("last_ts") or 0) for s in seen) > stale_days * 86400
        if stale or any(x.get("qid") in due_ids for x in pending):
            level = "fading"
    else:
        level = "learning"
    return {
        "level": level, "label": MASTERY_LABELS[level], "total": len(qs), "seen": len(seen),
        "solo_correct": solo, "delayed_correct": delayed, "pending_review": len(pending), "taught": taught,
    }


# ---------------------------------------------------------------- 今日任务

def next_step(progress: Dict[str, Any], topics: List[Dict[str, Any]], questions: List[Dict[str, Any]]) -> Dict[str, str]:
    """下一步学哪节：先做完没做过的题，再讲给 AI 听；暂挂的小节排在最后。"""
    states = progress.get("topics") or {}
    open_topics = [t for t in topics if not (states.get(t["id"]) or {}).get("teach_ai_passed")]
    open_topics.sort(key=lambda t: (states.get(t["id"]) or {}).get("status") == "deferred")
    if not open_topics:
        return {"kind": "final" if topics else "none", "topic_id": "", "title": ""}
    t = open_topics[0]
    fresh = any(q.get("topic_id") == t["id"] and question_priority(progress, q, set()) == 1 for q in questions)
    return {"kind": "practice" if fresh else "teach", "topic_id": t["id"], "title": str(t.get("title") or "")}


def today_tasks(
    progress: Dict[str, Any], topics: List[Dict[str, Any]], questions: List[Dict[str, Any]],
    review_left: int, exam_date: str = "", now: Optional[float] = None,
) -> Dict[str, Any]:
    now = time.time() if now is None else now
    today = _day(now)
    stats = progress.get("q_stats") or {}
    ids = {str(q.get("id")) for q in questions}
    fresh_left = sum(1 for q in questions if question_priority(progress, q, set()) == 1)
    new_done = sum(1 for qid, s in stats.items() if qid in ids and s.get("first_day") == today)
    review_done = sum(1 for s in stats.values() if s.get("review_day") == today)
    # 用今早的剩余量计算，避免目标随着做题不断变化
    morning = fresh_left + new_done
    left = days_until(exam_date, now)
    ideal = min(NEW_PER_DAY_WITHOUT_EXAM, morning) if left is None else math.ceil(morning / max(1, left))
    target = min(ideal, NEW_PER_DAY_CAP)
    step = next_step(progress, topics, questions)
    return {
        "review_left": review_left, "review_done": review_done,
        "new_target": target, "new_done": new_done, "new_left_total": fresh_left,
        "over_capacity": ideal > target,
        "next": step,
        "done": review_left == 0 and new_done >= target and (new_done > 0 or review_done > 0 or morning == 0),
    }


# ---------------------------------------------------------------- 判分

VERDICTS = ("对", "错", "答案对但理由错", "只有答案")


def score_or_none(raw: Any) -> Optional[int]:
    """分数必须是 0–100 的数字；缺失或无法识别时不给默认分。"""
    if isinstance(raw, bool):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return int(round(value)) if 0 <= value <= 100 else None


def wrong_reason(question: Dict[str, Any], choice_key: str, user_answer: str) -> str:
    """具体到所选选项的错因；没有作者标注时如实对照答案，不编造原因。"""
    notes = question.get("option_notes")
    if isinstance(notes, dict) and str(notes.get(choice_key.upper()) or "").strip():
        return str(notes[choice_key.upper()]).strip()
    hint = str(question.get("error_hint") or "").strip()
    if hint and hint != LEGACY_ERROR_HINT:
        return hint
    if question.get("options"):
        return f"你选了 {choice_key.upper()}，正确答案是 {question.get('answer')}。对照解析，找出从哪一步开始不同。"
    return f"你的答案是「{user_answer[:60]}」，标准答案是「{str(question.get('answer') or '')[:120]}」。"


LEGACY_ERROR_HINT = "先对照题干条件再检查一遍，不要只看提示。"

# 解析里按字母点名选项（如「B 项错在…」）时不能打乱选项，否则解析会指错
OPTION_LETTER_REF_RE = re.compile(
    r"(?:选项|选择|应选|故选|选|答案[为是:：]?)\s*[A-F](?![A-Za-z])"
    r"|(?<![A-Za-z])[A-F]\s*(?:选项|项|错误|正确|错|对|不对|[、和与])"
    r"|(?:^|[\s；;，,。(（])[A-F]\s*[:：.]", re.MULTILINE)


def refers_to_option_letters(question: Dict[str, Any]) -> bool:
    texts = [question.get("explanation"), question.get("error_hint"), question.get("hint"), *(question.get("steps") or [])]
    return any(OPTION_LETTER_REF_RE.search(str(t or "")) for t in texts)
