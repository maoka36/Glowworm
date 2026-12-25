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
CHECK_GAPS_DAYS = (1, 3, 7, 14)  # 同一节连续抽查通过后，隔更久再抽
CHECKS_PER_DAY = 5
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


# ---------------------------------------------------------------- 隔天抽查

def _is_check(progress: Dict[str, Any], qid: str, now: float) -> bool:
    """之前某天独立做对、不在错题队列里的题，今天第一次再做，就是一次抽查。"""
    st = (progress.get("q_stats") or {}).get(qid) or {}
    return bool(
        st.get("last_ok") and not st.get("last_aided") and st.get("last_ts")
        and _day(float(st["last_ts"])) != _day(now) and _find(list(progress.get("review_queue") or []), qid) < 0)


def spot_checks(
    progress: Dict[str, Any], questions: List[Dict[str, Any]], exam_date: str = "", now: Optional[float] = None,
) -> List[str]:
    """今天该抽查的题：每节最多 1 道，每天最多 5 道。

    只由作答记录和当前日期算出，不依赖会话；重启、换 Agent、隔几天再开，结果都一样。
    """
    now = time.time() if now is None else now
    today = _day(now)
    stats = progress.get("q_stats") or {}
    left = days_until(exam_date, now)
    gaps = (1,) if left is not None and left <= 3 else CHECK_GAPS_DAYS
    by_topic: Dict[str, List[Dict[str, Any]]] = {}
    for q in questions:
        by_topic.setdefault(str(q.get("topic_id") or ""), []).append(q)

    rows, done_today = [], 0
    for qs in by_topic.values():
        # 忽略日期在今天之后的记录：系统时间调错过再改回来时会出现
        log = sorted(c for q in qs for c in (stats.get(str(q.get("id"))) or {}).get("checks") or [] if c[0] <= today)
        done_today += sum(c[0] == today for c in log)
        streak = 0
        for _, ok in reversed(log):
            if not ok:
                break
            streak += 1
        if log:
            passed = (datetime.strptime(today, "%Y-%m-%d") - datetime.strptime(log[-1][0], "%Y-%m-%d")).days
            if passed < gaps[min(streak, len(gaps) - 1)]:
                continue
        pool = [q for q in qs if _is_check(progress, str(q.get("id")), now)]
        if not pool:
            continue

        def rank(q: Dict[str, Any]) -> tuple:
            st = stats[str(q["id"])]
            # 没抽过的优先，其次是能自动判分的、更难的、更久没做的
            return len(st.get("checks") or []), q.get("type") == "short", -(parse_level(q.get("level")) or 2), st["last_ts"], str(q["id"])

        best = min(pool, key=rank)
        rows.append((streak, stats[str(best["id"])]["last_ts"], str(best["id"])))
    return [qid for _, _, qid in sorted(rows)[:max(0, CHECKS_PER_DAY - done_today)]]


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

    check = _is_check(progress, qid, now)
    outcome = update_review_queue(
        progress, question, topic_title, ok, error_spot, aided=aided, exam_date=exam_date, now=now)

    today = _day(now)
    st = stats.setdefault(qid, {"attempts": 0, "correct": 0, "first_day": today, "ok_days": []})
    st["attempts"] += 1
    st["correct"] += int(ok)
    st.update({"last_ok": ok, "last_aided": aided, "last_ts": now})
    if ok and not aided and today not in st["ok_days"]:
        st["ok_days"] = (st["ok_days"] + [today])[-10:]
    if check:
        st["checks"] = (list(st.get("checks") or []) + [[today, bool(ok and not aided)]])[-10:]
    if check or outcome in ("advanced", "graduated", "reset"):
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
    return {"outcome": outcome, "check": check, "undo": undo}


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


# ---------------------------------------------------------------- 难度与目标分数

LEVEL_LABELS = {1: "基础", 2: "变式", 3: "综合"}
_LEVEL_WORDS = {"1": 1, "2": 2, "3": 3, "基础": 1, "变式": 2, "综合": 3, "easy": 1, "medium": 2, "hard": 3}
WARMUP_BASICS = 2  # 冲高分时每节只留几道基础题热身


def parse_level(raw: Any) -> int:
    """题目难度 1 基础 / 2 变式 / 3 综合；认不出来返回 0。"""
    return _LEVEL_WORDS.get(str(raw or "").strip().lower(), 0)


def score_band(target: Any) -> int:
    value = score_or_none(target)
    value = 75 if value is None else value
    return 60 if value <= 65 else 90 if value >= 85 else 75


def required_questions(questions: List[Dict[str, Any]], target: Any) -> List[Dict[str, Any]]:
    """按目标分数算必做题，其余为选做。

    60 分：综合题选做；75 分：全做；90 分：每节只留 2 道基础题，时间给变式和综合。
    老师划的原题、没标难度的旧题，任何档位都必做。
    """
    band = score_band(target)
    basics: Dict[str, int] = {}
    out = []
    for q in questions:
        level = parse_level(q.get("level"))
        src = q.get("source")
        if level and not (isinstance(src, dict) and src.get("from") == "原题"):
            if band == 60 and level == 3:
                continue
            if band == 90 and level == 1:
                tid = str(q.get("topic_id") or "")
                basics[tid] = basics.get(tid, 0) + 1
                if basics[tid] > WARMUP_BASICS:
                    continue
        out.append(q)
    return out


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
    current_id: str = "", skipped: Optional[List[str]] = None, optional: Optional[set] = None,
) -> Optional[Dict[str, Any]]:
    """从当前题往后轮转，取优先级最高的一题；没做过的题由易到难，选做题排在必做题后面，刚跳过的题排到最后。"""
    if not questions:
        return None
    idx = next((i for i, q in enumerate(questions) if str(q.get("id")) == current_id), -1)
    rotated = questions[idx + 1:] + questions[:idx + 1] if idx >= 0 else list(questions)
    others = [q for q in rotated if str(q.get("id")) != current_id] or rotated
    skip = set(skipped or [])
    extra = optional or set()

    def rank(q: Dict[str, Any]) -> tuple:
        qid, prio = str(q.get("id")), float(question_priority(progress, q, due_ids))
        level = (parse_level(q.get("level")) or 2) if prio == 1 else 0
        if prio == 1 and qid in extra:
            prio = 2.5
        return prio + (10 if qid in skip else 0), level

    return min(others, key=rank)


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


def carry_progress(
    old_questions: List[Dict[str, Any]], old_topics: List[Dict[str, Any]], old: Dict[str, Any],
    new_questions: List[Dict[str, Any]], new_topics: List[Dict[str, Any]], new: Dict[str, Any], sign: Any,
) -> int:
    """同名课程重新导入时，把内容没变的题的作答记录搬到新课程，返回搬过来的题数。

    按内容（sign）对应，不看题号；改过答案的题按新题处理，免得沿用按错误答案判的结果。
    """
    old_ids = {sign(q): str(q.get("id")) for q in old_questions}
    moved = {}
    topic_of = {}
    for q in new_questions:
        src = old_ids.pop(sign(q), None)
        if src:
            moved[src] = str(q.get("id"))
            topic_of[src] = str(q.get("topic_id") or "")
    stats = old.get("q_stats") or {}
    new["q_stats"] = {moved[k]: copy.deepcopy(v) for k, v in stats.items() if k in moved}
    new["review_queue"] = [
        {**copy.deepcopy(x), "qid": moved[x["qid"]], "topic_id": topic_of[x["qid"]]}
        for x in old.get("review_queue") or [] if x.get("qid") in moved]
    new["collected_question_ids"] = [moved[x] for x in old.get("collected_question_ids") or [] if x in moved]
    new["draw_count"] = len(new["collected_question_ids"])
    new["recent_results"] = list(old.get("recent_results") or [])

    by_title = {str(t.get("title") or "").strip(): t["id"] for t in old_topics if t.get("id")}
    for t in new_topics:
        src = (old.get("topics") or {}).get(by_title.get(str(t.get("title") or "").strip(), ""))
        if src:
            new["topics"][t["id"]] = {**new["topics"][t["id"]], **copy.deepcopy(src)}
        ids = {str(q.get("id")) for q in new_questions if q.get("topic_id") == t["id"]}
        new["topics"][t["id"]]["answered_qids"] = [i for i in new["q_stats"] if i in ids]
    if new_topics and all((new["topics"].get(t["id"]) or {}).get("teach_ai_passed") for t in new_topics):
        new["mixed_quiz_completed"] = bool(old.get("mixed_quiz_completed"))
    return len(new["q_stats"])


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
