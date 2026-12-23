#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Fast-boot Local HTTP + SSE Sync Server (Fixed 127.0.0.1:18765).
Binds TCP port BEFORE scanning disk so cold-start readiness is < 50ms.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import random
import re
import subprocess
import sys
import threading
import time
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import core_pack as cp  # noqa: E402


class HubState:
    def __init__(self, initial_course: Optional[str] = None) -> None:
        self.skill_dir = cp.skill_root_dir()
        self.courses_root = cp.courses_root_dir()
        self.ui_dir = self.skill_dir / "ui"
        self.cond = threading.Condition()
        self.version = 1
        self._explicit_initial = initial_course
        self._active_slug: Optional[str] = None
        saved = cp.read_json(self.skill_dir / ".active_course.json", {})
        saved_slug = saved.get("course_slug") if isinstance(saved, dict) else None
        self._previous_slug: Optional[str] = saved_slug if saved_slug else None
        self.generation: Dict[str, Any] = {
            "active": False,
            "percent": 0,
            "cells": 0,
            "cell_total": 16,
            "status": "",
            "message": "首次生成需要一点时间。",
        }

    @property
    def active_course_slug(self) -> str:
        if self._active_slug and (self.courses_root / self._active_slug).is_dir():
            return self._active_slug
        if self._explicit_initial:
            s = cp.safe_filename(self._explicit_initial)
            self._explicit_initial = None
            if (self.courses_root / s).is_dir():
                self._set_slug(s)
                return s
        return ""

    def previous_course_slug(self) -> str:
        if self._previous_slug and (self.courses_root / self._previous_slug).is_dir():
            return self._previous_slug
        courses = cp.list_courses_summary(self.courses_root)
        return courses[0]["slug"] if courses else ""

    def _set_slug(self, slug: str) -> None:
        self._active_slug = slug
        self._previous_slug = slug
        cp.atomic_write_json(self.skill_dir / ".active_course.json", {"course_slug": slug, "updated_at": cp.now_iso()})

    def unload_course(self) -> None:
        if self._active_slug:
            self._previous_slug = self._active_slug
        self._active_slug = None
        self._explicit_initial = None

    def bump(self, new_slug: Optional[str] = None) -> None:
        with self.cond:
            if new_slug:
                clean = cp.safe_filename(new_slug)
                if (self.courses_root / clean).is_dir():
                    self._set_slug(clean)
            self.version += 1
            self.cond.notify_all()


HUB: Optional[HubState] = None


def build_mixed_queue(spec: Dict[str, Any]) -> list:
    fqs = cp.final_bank(spec)
    if fqs:
        random.shuffle(fqs)
        return fqs
    qs = cp.chapter_bank(spec)
    random.shuffle(qs)
    return qs


def build_chapter_queue(spec: Dict[str, Any], topic_id: str) -> list:
    qs = [q for q in cp.chapter_bank(spec) if q.get("topic_id") == topic_id]
    random.shuffle(qs)
    return qs


def clamp_generation(body: Dict[str, Any], current: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    cur = dict(current or {})
    cell_total = 16
    done = bool(body.get("done"))
    start = bool(body.get("start"))
    percent = body.get("percent", cur.get("percent", 0))
    try:
        percent = max(0, min(100, int(percent)))
    except (TypeError, ValueError):
        percent = int(cur.get("percent") or 0)
    if done:
        percent = 100
    cells = body.get("cells")
    if cells is None:
        cells = 0 if percent <= 0 else max(1, min(cell_total, round(percent / 100 * cell_total)))
    try:
        cells = max(0, min(cell_total, int(cells)))
    except (TypeError, ValueError):
        cells = 0
    status = str(body.get("status") or cur.get("status") or "").strip()
    if start and not status:
        status = "首次生成需要一点时间，正在建立知识体系"
    if done and not status:
        status = "生成完成"
    active = False if done else True if start or body.get("active", True) else False
    if start:
        active = True
        if percent <= 0:
            percent = 4
            cells = max(cells, 1)
    return {
        "active": active,
        "percent": percent,
        "cells": cells,
        "cell_total": cell_total,
        "status": status,
        "message": "首次生成需要一点时间。",
    }


def public_payload() -> Dict[str, Any]:
    assert HUB is not None
    payload = cp.build_public_ui_payload(HUB.active_course_slug, HUB.previous_course_slug())
    payload["generation"] = dict(HUB.generation)
    return payload


def import_course_from_spec(spec_data: Dict[str, Any]) -> Dict[str, Any]:
    assert HUB is not None
    raw_title = spec_data.get("course_title") or "期末重点复习"
    slug = cp.safe_filename(raw_title)
    cdir = HUB.courses_root / slug
    cdir.mkdir(parents=True, exist_ok=True)

    spec_data.setdefault("course_title", raw_title)
    spec_data.setdefault("subject_mode", "mixed")
    spec_data.setdefault("formula_border", spec_data["subject_mode"] != "humanities")
    spec_data.setdefault("topics", [])
    spec_data.setdefault("questions", [])
    spec_data.setdefault("final_questions", [])
    spec_data.setdefault("study_segments", spec_data.get("study_segments") or [])
    spec_data.setdefault("knowledge_system", spec_data.get("knowledge_system") or {})
    spec_data.setdefault("glossary", spec_data.get("glossary") or [])
    cp.sanitize_banks(spec_data)

    topics = []
    for idx, t in enumerate(spec_data["topics"], 1):
        t.setdefault("id", f"T{idx:02d}")
        w = int(t.get("weight", 92))
        t["weight"] = w
        t["weight_tier"] = t.get("weight_tier") or cp.weight_to_tier(w)
        t["rarity"] = t.get("rarity") or cp.rarity_for_topic(t)
        topics.append(t)
    topics.sort(key=lambda x: int(x.get("weight", 92)), reverse=True)
    spec_data["topics"] = topics

    for idx, q in enumerate(spec_data["questions"], 1):
        q.setdefault("id", f"Q{idx:02d}")
        if not q.get("topic_id") and topics:
            q["topic_id"] = topics[0]["id"]
        cp.normalize_question(q)
    for idx, q in enumerate(spec_data["final_questions"], 1):
        q.setdefault("id", f"FQ{idx:02d}")
        if not q.get("topic_id") and topics:
            q["topic_id"] = topics[0]["id"]
        cp.normalize_question(q)

    t_prog = {
        t["id"]: {
            "status": "practicing" if i == 0 else "pending",
            "teach_ai_passed": False,
            "teach_ai_score": None,
            "weak_flag": False,
            "practiced_count": 0,
            "correct_count": 0,
            "answered_qids": [],
            "last_error_spot": "",
            "user_summary": t.get("default_user_summary", ""),
        }
        for i, t in enumerate(topics)
    }
    progress = {"topics": t_prog, "recent_results": [], "mixed_quiz_completed": False, "cards": [], "collected_question_ids": []}
    first_tid = topics[0]["id"] if topics else ""
    chapter_queue = build_chapter_queue(spec_data, first_tid)
    first_q = chapter_queue[0] if chapter_queue else None
    runtime = {
        "course_slug": slug,
        "stage": "overview",
        "active_topic_id": first_tid,
        "current_question": first_q,
        "feedback": None,
        "teach_dialogue": [],
        "score_modal": None,
        "chapter_queue": chapter_queue,
        "mixed_queue": [],
        "mixed_index": 0,
        "updated_at": cp.now_iso(),
    }

    progress["cards"] = cp.build_cards_for_course(spec_data, progress)
    cp.render_course_markdown_files(cdir, spec_data, progress)
    cp.save_course_session(cdir, spec_data, progress, runtime)
    HUB.generation = {
        "active": False,
        "percent": 100,
        "cells": 16,
        "cell_total": 16,
        "status": "课程包已导入",
        "message": "首次生成需要一点时间。",
    }
    HUB.bump(slug)
    return {"ok": True, "course_slug": slug, "topics_count": len(topics)}


def apply_agent_sync(body: Dict[str, Any]) -> Dict[str, Any]:
    assert HUB is not None
    if "topics" in body and isinstance(body["topics"], list):
        return import_course_from_spec(body)

    slug = cp.safe_filename(body["course_slug"]) if body.get("course_slug") else HUB.active_course_slug
    if not slug or not (HUB.courses_root / slug).is_dir():
        return {"ok": False, "error": "当前未导入课程"}

    cdir = HUB.courses_root / slug
    spec, progress, runtime = cp.ensure_course_session(cdir)
    act = body.get("action") or ("teach_score" if "raw_score" in body else "teach_turn" if "text" in body else "")

    if act == "teach_turn":
        tid = body.get("topic_id") or runtime.get("active_topic_id")
        if body.get("reset") or runtime.get("stage") != "teach_ai":
            runtime["teach_dialogue"] = []
        runtime["stage"] = "teach_ai"
        runtime["active_topic_id"] = tid
        runtime.setdefault("teach_dialogue", []).append({"role": body.get("role", "ai"), "text": body.get("text", ""), "ts": cp.now_iso()})
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump(slug)
        return {"ok": True}

    if act == "teach_score":
        tid = body.get("topic_id") or runtime.get("active_topic_id")
        t_obj = next((t for t in spec.get("topics", []) if t["id"] == tid), None) or (spec["topics"][0] if spec.get("topics") else None)
        if not t_obj:
            return {"ok": False, "error": "考点不存在"}
        tid = t_obj["id"]
        pline = cp.pass_line_for_topic(t_obj)
        fscore, passed = cp.apply_hidden_positivity_score(cdir, int(body.get("raw_score", 80)), pline)
        tst = progress["topics"].setdefault(tid, {})
        tst["teach_ai_score"] = fscore
        if passed:
            tst["teach_ai_passed"] = True
            tst["status"] = "passed"
            tst["weak_flag"] = False
            if body.get("user_summary"):
                tst["user_summary"] = body["user_summary"]
            cp.append_teach_summary_log(cdir, tid, t_obj["title"], t_obj.get("key_formula", ""), tst.get("user_summary") or "已掌握核心逻辑", body.get("feedback", ""))

        nxt = next((t["id"] for t in spec.get("topics", []) if not progress["topics"].get(t["id"], {}).get("teach_ai_passed")), None)
        runtime["stage"] = "teach_ai"
        runtime["score_modal"] = {
            "topic_id": tid,
            "topic_title": t_obj["title"],
            "score": fscore,
            "pass_line": pline,
            "passed": passed,
            "feedback": body.get("feedback", ""),
            "user_summary": tst.get("user_summary", ""),
            "next_topic_id": nxt,
            "all_completed": nxt is None,
        }
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump(slug)
        return {"ok": True, "score": fscore, "passed": passed, "next_topic_id": nxt}

    if act == "push_feedback":
        ok = bool(body.get("correct", True))
        tid = runtime.get("active_topic_id")
        q = runtime.get("current_question") or {}
        progress.setdefault("recent_results", []).append(ok)
        progress["recent_results"] = progress["recent_results"][-12:]
        if tid in progress["topics"]:
            tst = progress["topics"][tid]
            tst["practiced_count"] = int(tst.get("practiced_count", 0)) + 1
            if q.get("id") and q["id"] not in tst.setdefault("answered_qids", []):
                tst["answered_qids"].append(q["id"])
            tst["weak_flag"] = not ok
            if not ok and body.get("error_spot"):
                tst["last_error_spot"] = body["error_spot"]
        runtime["feedback"] = {
            "correct": ok,
            "user_answer": body.get("user_answer", ""),
            "error_spot": body.get("error_spot", ""),
            "encouragement": body.get("encouragement", ""),
            "mascot_mood": "happy" if ok else "comfort",
        }
        if ok:
            cp.update_hidden_positivity(cdir, 3)
        else:
            t_obj = next((t for t in spec.get("topics", []) if t["id"] == tid), {"title": tid or "考点"})
            cp.append_wrong_question_log(cdir, t_obj["title"], q.get("stem", ""), body.get("user_answer", ""), body.get("error_spot", ""), q.get("steps", []))
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump(slug)
        return {"ok": True}

    if act == "unlock_cards":
        bonus = [x.strip() for x in str(body.get("bonus_topics", "")).split(",") if x.strip()]
        progress["mixed_quiz_completed"] = True
        progress["achievement_unlocked"] = True
        progress["collected_question_ids"] = [q.get("id") for q in cp.card_source_questions(spec) if q.get("id")]
        progress["draw_count"] = len(progress["collected_question_ids"])
        progress["cards"] = cp.build_cards_for_course(spec, progress, bonus)
        runtime["stage"] = "gacha_album"
        runtime["score_modal"] = None
        cp.save_course_session(cdir, spec, progress, runtime)
        progress["poster_path"] = str(cp.export_draw_poster(cdir))
        cp.save_course_session(cdir, spec, progress, runtime)
        out = cp.export_standalone_album_html(cdir)
        HUB.bump(slug)
        return {"ok": True, "cards_count": len(progress["cards"]), "album_html": str(out)}

    if act == "push_question" or "question" in body:
        q = body.get("question", body)
        tid = body.get("topic_id") or q.get("topic_id") or runtime.get("active_topic_id")
        q["topic_id"] = tid
        if cp.is_teaching_question(q):
            return {"ok": False, "error": "讲解例题只用于开篇讲解，不能进入章节库"}
        q.setdefault("id", f"Q{len(spec.get('questions', [])) + 1:02d}")
        if q["id"] not in {x.get("id") for x in spec.get("questions", [])}:
            spec.setdefault("questions", []).append(q)
            cp.sanitize_banks(spec)
            cp.render_course_markdown_files(cdir, spec, progress)
        runtime.update({"stage": "practice", "active_topic_id": tid, "current_question": q, "feedback": None, "score_modal": None})
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump(slug)
        return {"ok": True, "question_id": q["id"]}

    return {"ok": False, "error": "未知同步指令"}


def extract_json_block(raw_text: str) -> Optional[Dict[str, Any]]:
    txt = (raw_text or "").strip()
    if not txt:
        return None
    for candidate in [txt] + re.findall(r"```(?:json|review-pack)?\s*([\s\S]*?)```", txt, flags=re.I):
        try:
            obj = json.loads(candidate.strip())
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    i, j = txt.find("{"), txt.rfind("}")
    if 0 <= i < j:
        try:
            obj = json.loads(txt[i : j + 1])
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    return None


def handle_local_interact(body: Dict[str, Any]) -> Dict[str, Any]:
    assert HUB is not None
    slug = HUB.active_course_slug
    if not slug or not (HUB.courses_root / slug).is_dir():
        return {"ok": False, "error": "未选择课程"}

    cdir = HUB.courses_root / slug
    spec, progress, runtime = cp.ensure_course_session(cdir)
    kind = body.get("type", "")

    if kind == "set_stage":
        target = body.get("stage", "practice")
        if target in ("mixed_quiz", "gacha_album"):
            all_ok = bool(spec.get("topics")) and all(progress["topics"].get(t["id"], {}).get("teach_ai_passed") for t in spec["topics"])
            if target == "gacha_album" and not progress.get("mixed_quiz_completed"):
                return {"ok": False, "error": "完成终章抽卡后解锁卡册"}
            if target == "mixed_quiz" and not all_ok:
                return {"ok": False, "error": "需通过全部小节的『模拟教 AI』后解锁终章"}
        runtime["stage"] = target
        if target == "practice":
            tid = runtime.get("active_topic_id") or ((spec.get("topics") or [{}])[0].get("id") or "")
            queue = build_chapter_queue(spec, tid)
            runtime["chapter_queue"] = queue
            runtime["current_question"] = queue[0] if queue else None
            runtime["feedback"] = None
        if target == "mixed_quiz":
            runtime["mixed_queue"] = build_mixed_queue(spec)
            runtime["mixed_index"] = 0
            runtime["current_question"] = runtime["mixed_queue"][0] if runtime["mixed_queue"] else None
            runtime["feedback"] = None
            progress["cards"] = cp.build_cards_for_course(spec, progress, runtime.get("mixed_correct_topics"))
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump()
        return {"ok": True}

    if kind == "select_topic":
        tid = body.get("topic_id", "")
        stage = body.get("stage", "practice")
        runtime.update({"active_topic_id": tid, "stage": stage, "feedback": None, "score_modal": None})
        if stage == "practice":
            queue = build_chapter_queue(spec, tid)
            runtime["chapter_queue"] = queue
            if queue:
                runtime["current_question"] = queue[0]
        elif stage == "teach_ai":
            t_obj = next((t for t in spec.get("topics", []) if t["id"] == tid), None)
            if t_obj and (not runtime.get("teach_dialogue") or body.get("reset_teach")):
                starter = t_obj.get("teach_starter") or f"同桌，关于『{t_obj['title']}』最关键的判断条件和易错点，你能用自己的话给我讲明白吗？"
                runtime["teach_dialogue"] = [{"role": "ai", "text": starter, "ts": cp.now_iso()}]
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump()
        return {"ok": True}

    if kind == "next_bank_question":
        if runtime.get("stage") == "mixed_quiz":
            mq = runtime.get("mixed_queue") or []
            nxt = int(runtime.get("mixed_index", 0)) + 1
            if nxt < len(mq):
                runtime.update({"mixed_index": nxt, "current_question": mq[nxt], "feedback": None})
            else:
                progress["mixed_quiz_completed"] = True
                progress["achievement_unlocked"] = True
                progress["cards"] = cp.build_cards_for_course(spec, progress, runtime.get("mixed_correct_topics"))
                runtime.update({"stage": "gacha_album", "feedback": None})
                cp.save_course_session(cdir, spec, progress, runtime)
                poster = cp.export_draw_poster(cdir)
                progress["poster_path"] = str(poster)
                cp.save_course_session(cdir, spec, progress, runtime)
                cp.export_standalone_album_html(cdir)
        else:
            tid = runtime.get("active_topic_id")
            qs = runtime.get("chapter_queue") or [q for q in cp.chapter_bank(spec) if q.get("topic_id") == tid]
            if qs:
                cur_id = (runtime.get("current_question") or {}).get("id")
                idx = next((i for i, q in enumerate(qs) if q.get("id") == cur_id), -1)
                runtime.update({"current_question": qs[(idx + 1) % len(qs)], "feedback": None})
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump()
        return {"ok": True}

    if kind == "grade_local":
        q = runtime.get("current_question") or {}
        u_ans = str(body.get("user_answer", "")).strip()
        if not q or not u_ans:
            return {"ok": False, "error": "请先选择题卡并填写答案"}
        if body.get("question_id") and str(q.get("id")) != str(body["question_id"]):
            return {"ok": False, "error": "题卡已切换，请在当前题卡上作答"}
        if runtime.get("feedback") is not None:
            return {"ok": True, "correct": runtime["feedback"].get("correct"), "already_graded": True}
        ok = cp.matches_answer(q, u_ans)
        tid = q.get("topic_id") or runtime.get("active_topic_id")
        progress.setdefault("recent_results", []).append(ok)
        progress["recent_results"] = progress["recent_results"][-12:]
        t_obj = next((t for t in spec.get("topics", []) if t["id"] == tid), {"title": tid or "当前小节", "pitfalls": ""})
        if tid in progress["topics"]:
            tst = progress["topics"][tid]
            tst["practiced_count"] = int(tst.get("practiced_count", 0)) + 1
            if q.get("id") and q["id"] not in tst.setdefault("answered_qids", []):
                tst["answered_qids"].append(q["id"])
            tst["weak_flag"] = not ok
            if not ok:
                tst["last_error_spot"] = q.get("error_hint") or t_obj.get("pitfalls") or "请对照题目条件和标准答案再检查一遍"
        if runtime.get("stage") == "mixed_quiz" and ok and tid:
            ml = runtime.setdefault("mixed_correct_topics", [])
            if tid not in ml:
                ml.append(tid)
        if q.get("id") and runtime.get("stage") in ("practice", "mixed_quiz"):
            collected = progress.setdefault("collected_question_ids", [])
            if q["id"] not in collected:
                collected.append(q["id"])
            progress["draw_count"] = len(collected)
            progress["cards"] = cp.build_cards_for_course(spec, progress, runtime.get("mixed_correct_topics"))
        err = "" if ok else (q.get("error_hint") or t_obj.get("pitfalls") or "请对照下方解析再检查一遍。")
        runtime["feedback"] = {
            "correct": ok,
            "user_answer": u_ans,
            "error_spot": err,
            "encouragement": "思路很稳！" if ok else "没关系，看一眼下方解析马上就通～",
            "mascot_mood": "happy" if ok else "comfort",
        }
        if ok:
            cp.update_hidden_positivity(cdir, 3)
        else:
            cp.append_wrong_question_log(cdir, t_obj.get("title", "考点"), q.get("stem", ""), u_ans, err, q.get("steps", []))
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump()
        return {"ok": True, "correct": ok}

    if kind == "defer_topic":
        tid = body.get("topic_id") or runtime.get("active_topic_id")
        if tid in progress["topics"] and not progress["topics"][tid].get("teach_ai_passed"):
            progress["topics"][tid]["status"] = "deferred"
        nxt = next((t["id"] for t in spec.get("topics", []) if t["id"] != tid and not progress["topics"].get(t["id"], {}).get("teach_ai_passed")), tid)
        queue = build_chapter_queue(spec, nxt)
        runtime.update({
            "active_topic_id": nxt,
            "stage": "practice",
            "chapter_queue": queue,
            "current_question": queue[0] if queue else None,
            "feedback": None,
            "score_modal": None,
        })
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump()
        return {"ok": True}

    if kind == "close_score_modal":
        modal = runtime.get("score_modal") or {}
        runtime["score_modal"] = None
        if modal.get("passed"):
            nxt = modal.get("next_topic_id")
            if nxt:
                queue = build_chapter_queue(spec, nxt)
                runtime.update({
                    "active_topic_id": nxt,
                    "stage": "practice",
                    "chapter_queue": queue,
                    "current_question": queue[0] if queue else None,
                    "feedback": None,
                })
            else:
                mq = build_mixed_queue(spec)
                runtime.update({"stage": "mixed_quiz", "mixed_queue": mq, "mixed_index": 0, "current_question": mq[0] if mq else None, "feedback": None})
        cp.save_course_session(cdir, spec, progress, runtime)
        HUB.bump()
        return {"ok": True}

    return {"ok": False, "error": f"Unknown type: {kind}"}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        pass

    def _json(self, data: Any, code: int = 200) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(raw)

    def _body(self) -> Dict[str, Any]:
        n = int(self.headers.get("Content-Length", "0") or "0")
        if n <= 0:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:
        assert HUB is not None
        route = urllib.parse.urlparse(self.path).path
        if route == "/api/health":
            self._json({"ok": True, "pid": os.getpid()})
            return
        if route == "/api/state":
            self._json(public_payload())
            return
        if route == "/api/poll-actions":
            qf = HUB.skill_dir / ".pending_actions.json"
            acts = cp.read_json(qf, []) or []
            if acts:
                cp.atomic_write_json(qf, [])
            self._json({"pending_count": len(acts), "actions": acts})
            return
        if route == "/api/events":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            seen = -1
            try:
                while True:
                    with HUB.cond:
                        if HUB.version == seen:
                            HUB.cond.wait(timeout=15.0)
                        cur = HUB.version
                    if cur != seen:
                        seen = cur
                        msg = f"event: state\ndata: {json.dumps(public_payload(), ensure_ascii=False)}\n\n"
                        self.wfile.write(msg.encode("utf-8"))
                    else:
                        self.wfile.write(b": hb\n\n")
                    self.wfile.flush()
            except OSError:
                return
        if route == "/api/download-poster":
            slug = HUB.active_course_slug
            if not slug:
                self._json({"ok": False}, 404)
                return
            out = cp.export_draw_poster(HUB.courses_root / slug)
            raw = out.read_bytes()
            ctype = "image/png" if out.suffix.lower() == ".png" else "text/html; charset=utf-8"
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{urllib.parse.quote(slug + '_抽卡海报' + out.suffix)}")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return

        if route == "/api/download-album":
            slug = HUB.active_course_slug
            if not slug:
                self._json({"ok": False}, 404)
                return
            out = cp.export_standalone_album_html(HUB.courses_root / slug)
            raw = out.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{urllib.parse.quote(slug + '_卡册.html')}")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return

        rel = "index.html" if route in ("/", "") else route.lstrip("/")
        target = (HUB.ui_dir / rel).resolve()
        if HUB.ui_dir.resolve() not in target.parents or not target.is_file():
            self.send_error(404)
            return
        ctype = (
            "application/javascript; charset=utf-8" if target.suffix == ".js"
            else "text/css; charset=utf-8" if target.suffix == ".css"
            else "text/html; charset=utf-8" if target.suffix == ".html"
            else (mimetypes.guess_type(str(target))[0] or "application/octet-stream")
        )
        raw = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self) -> None:
        assert HUB is not None
        route = urllib.parse.urlparse(self.path).path
        body = self._body()

        if route == "/api/notify":
            HUB.bump(body.get("course_slug"))
            self._json({"ok": True})
            return
        if route == "/api/switch-course":
            HUB.bump(body.get("course_slug"))
            self._json({"ok": True, "course_slug": HUB.active_course_slug})
            return
        if route == "/api/unload-course":
            HUB.unload_course()
            HUB.bump()
            self._json({"ok": True, "has_course": False})
            return
        if route == "/api/agent-import":
            res = import_course_from_spec(body)
            self._json(res, 200 if res.get("ok") else 400)
            return
        if route == "/api/import-pack":
            raw_path = str(body.get("path") or "").strip()
            if not raw_path:
                self._json({"ok": False, "error": "请提供课程文件路径"}, 400)
                return
            try:
                spec = cp.load_spec_from_shared_path(Path(raw_path))
            except Exception as exc:
                self._json({"ok": False, "error": str(exc)}, 400)
                return
            res = import_course_from_spec(spec)
            self._json(res, 200 if res.get("ok") else 400)
            return
        if route == "/api/export-share":
            slug = HUB.active_course_slug or HUB.previous_course_slug()
            course_dir = (HUB.courses_root / slug) if slug else None
            res = cp.export_share_bundle(course_dir if course_dir and course_dir.is_dir() else None)
            self._json(res)
            return
        if route == "/api/open-course-folder":
            target = cp.course_pack_location(HUB.active_course_slug or HUB.previous_course_slug())
            if body.get("share"):
                target = cp.share_root_dir()
            self._json(cp.open_in_file_manager(target))
            return
        if route == "/api/generation":
            HUB.generation = clamp_generation(body, HUB.generation)
            HUB.bump()
            self._json({"ok": True, "generation": HUB.generation})
            return
        if route == "/api/agent-sync":
            res = apply_agent_sync(body)
            self._json(res, 200 if res.get("ok") else 400)
            return
        if route == "/api/paste-ai-output":
            obj = extract_json_block(body.get("raw_text", ""))
            if not obj:
                self._json({"ok": False, "error": "未识别到 JSON 题库或评分代码块"}, 400)
                return
            res = apply_agent_sync(obj)
            self._json(res, 200 if res.get("ok") else 400)
            return
        if route == "/api/local-interact":
            self._json(handle_local_interact(body))
            return
        if route == "/api/action":
            qf = HUB.skill_dir / ".pending_actions.json"
            items = cp.read_json(qf, []) or []
            entry = {"id": f"ACT-{int(time.time() * 1000)}", "ts": cp.now_iso(), **body}
            items.append(entry)
            cp.atomic_write_json(qf, items[-40:])
            slug = HUB.active_course_slug
            if slug and body.get("kind") == "teach_reply":
                cdir = HUB.courses_root / slug
                spec, progress, runtime = cp.ensure_course_session(cdir)
                runtime["stage"] = "teach_ai"
                runtime.setdefault("teach_dialogue", []).append({"role": "user", "text": body.get("user_input", ""), "ts": cp.now_iso()})
                cp.save_course_session(cdir, spec, progress, runtime)
                cp.update_hidden_positivity(cdir, 4)
                HUB.bump()
            self._json({"ok": True})
            return
        if route == "/api/prefs":
            self._json({"ok": True, "prefs": cp.save_ui_prefs(body)})
            return
        if route == "/api/pin-window":
            pin = bool(body.get("pinned", False))
            prefs = cp.save_ui_prefs({"pinned": pin})
            if sys.platform == "win32":
                ps1 = HUB.skill_dir / "scripts" / "win_topmost.ps1"
                if ps1.is_file():
                    subprocess.Popen(
                        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ps1), "-TopMost", "1" if pin else "0"],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
            self._json({"ok": True, "pinned": pin, "prefs": prefs})
            return
        if route == "/api/export-album":
            slug = HUB.active_course_slug
            if not slug:
                self._json({"ok": False}, 400)
                return
            out = cp.export_standalone_album_html(HUB.courses_root / slug, theme=body.get("theme"))
            self._json({"ok": True, "path": str(out)})
            return
        if route == "/api/export-poster":
            slug = HUB.active_course_slug
            if not slug:
                self._json({"ok": False}, 400)
                return
            out = cp.export_draw_poster(HUB.courses_root / slug)
            self._json({"ok": True, "path": str(out)})
            return
        self._json({"ok": False}, 404)


def main() -> int:
    cp.ensure_utf8_stdio()
    ap = argparse.ArgumentParser()
    ap.add_argument("--course", default=None)
    args = ap.parse_args()

    # Bind socket FIRST before any heavy disk scan -> <50ms cold start!
    ThreadingHTTPServer.allow_reuse_address = True
    httpd = ThreadingHTTPServer((cp.FIXED_HOST, cp.FIXED_PORT), Handler)

    global HUB
    HUB = HubState(args.course)

    lock = HUB.skill_dir / ".server_lock.json"
    cp.atomic_write_json(lock, {"pid": os.getpid(), "port": cp.FIXED_PORT, "url": cp.FIXED_URL})
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        try:
            lock.unlink()
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
