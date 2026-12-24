#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Portable Markdown-first course storage, privacy isolator, and standalone HTML exporter.
All paths are strictly relative to the skill directory (courses/). Zero personal paths.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

FIXED_HOST = "127.0.0.1"
FIXED_PORT = 18765
FIXED_URL = f"http://{FIXED_HOST}:{FIXED_PORT}"

WINDOWS_FORBIDDEN_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]+')
SPEC_BLOCK_RE = re.compile(r"<!--\s*COURSE_SPEC_JSON\s*(\{.*?\})\s*-->", re.DOTALL)
QUESTIONS_BLOCK_RE = re.compile(r"<!--\s*QUESTION_BANK_JSON\s*(\[.*?\])\s*-->", re.DOTALL)


def ensure_utf8_stdio() -> None:
    for name in ("stdin", "stdout", "stderr"):
        s = getattr(sys, name, None)
        if s is not None and hasattr(s, "reconfigure"):
            try:
                s.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def skill_root_dir() -> Path:
    return Path(__file__).resolve().parent.parent


def courses_root_dir() -> Path:
    d = skill_root_dir() / "courses"
    d.mkdir(parents=True, exist_ok=True)
    return d


def share_root_dir() -> Path:
    d = skill_root_dir() / "share"
    d.mkdir(parents=True, exist_ok=True)
    return d


def safe_filename(name: str, fallback: str = "course") -> str:
    # 统一做 Unicode NFC 规范化，安全保留日/韩/俄/德/法/阿拉伯等全部合法多语言字符，仅替换文件系统非法符号
    normalized = unicodedata.normalize("NFC", (name or "").strip())
    cleaned = WINDOWS_FORBIDDEN_RE.sub("_", normalized).rstrip(". ")
    cleaned = re.sub(r"\s+", "_", cleaned)
    return cleaned[:72] if cleaned else fallback


def now_iso() -> str:
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".tmp_", suffix=path.suffix)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
        try:
            os.chmod(tmp, 0o644)
        except OSError:
            pass
        os.replace(tmp, path)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def atomic_write_json(path: Path, data: Any) -> None:
    atomic_write_text(path, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def read_json(path: Path, default: Any = None) -> Any:
    if not path.is_file():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


# =============================================================================
# 双盲盒抽卡数值平衡配置（可根据课程体量微调）
# -----------------------------------------------------------------------------
# 设计目标：让每位同学在「一门完整课程副本（2~3 大章）」内就能稳稳触发 20 抽隐藏款保底！
# 基准测算（以 3 大章、共 ~60 题的课程为例）：
#   1. 大单元通关（题量 >= 15 题）：+3 抽/章（小单元 < 15 题 +2 抽/章） -> 3 大章共 9 抽
#   2. 单章连对奖励（本节首次连续答对 3 题，每章限 1 次）：+2 抽/章      -> 3 章共 6 抽
#   3. 模拟教 AI 过关（每章限 1 次）：+3 抽/章                           -> 3 章共 9 抽
#   4. 终章综合检验通关（每门课限 1 次）：+5 抽
# 合计：3 大章课程可获得 29 抽（2 大章也有 21 抽），另含初始 1 抽体验券，人人单副本必出隐藏款！
# 抽到重复物品自动折算「萤火碎片」，每 3 枚碎片可兑换 1 次抽卡机会。
# =============================================================================
GACHA_BALANCE: Dict[str, int] = {
    "initial_tickets": 1,         # 新用户首次启动赠送 1 抽体验券
    "large_unit_threshold": 15,   # 章节题量 >= 15 视为大单元
    "chapter_clear_large": 3,     # 大单元通关奖励抽数（大单元给更多）
    "chapter_clear_small": 2,     # 小单元通关奖励抽数
    "streak_trigger": 3,          # 单章内连续答对 3 题触发连对奖励
    "streak_reward": 2,           # 单章连对奖励抽数（每章限 1 次）
    "teach_pass_reward": 3,       # 模拟教 AI 过关奖励抽数（每章限 1 次）
    "final_clear_reward": 5,      # 终章综合检验通关奖励抽数
    "shards_per_duplicate": 1,    # 抽到已拥有物品折算的萤火碎片数
    "shards_to_ticket": 3,        # 兑换 1 次抽卡机会所需萤火碎片数
    "pity_sr": 4,                 # 小保底：每 4 抽必出 SR 及以上（优先未拥有）
    "pity_ssr": 10,               # 大保底：每 10 抽必出 SSR 或 隐藏款（优先未拥有）
    "pity_hidden": 20,            # 终极保底：每 20 抽必出最高级 隐藏款（HIDDEN）
}


def default_gacha_wallet() -> Dict[str, Any]:
    return {
        "tickets": GACHA_BALANCE["initial_tickets"],
        "shards": 0,
        "total_draws": 0,
        "pity_sr_count": 0,       # 距上次出 SR+ 已累计抽数
        "pity_ssr_count": 0,      # 距上次出 SSR/隐藏款 已累计抽数
        "pity_hidden_count": 0,   # 距上次出 隐藏款 已累计抽数
        # 现有 7 只基础玩偶全部默认直接开放；后续新增的特殊自定义玩偶默认走「隐藏锁定」由盲盒解锁
        "unlocked_mascots": [
            "mochi-cat",
            "journal-shiba",
            "bookmark-bun",
            "pixel-ghost",
            "night-owl",
            "ink-whale",
            "astral-orb",
        ],
        "unlocked_voices": [],
        "unlocked_accessories": [
            "acc-warm-scarf",
            "acc-santa-hat",
            "acc-reindeer-antlers",
            "acc-xmas-wreath",
        ],
        "equipped_accessory": "",
        "equipped_voice": "",
        "free_mascot_picks": 1,   # 首次进入角色展柜赠送 1 次免费任选解锁任意角色的机会
        "affinity": {},           # 角色好感度字典：{ mascot_id: int }（每抽中专属角色或隐藏语音 +1，上限不超过卡池专属物品数）
        "voice_settings": {},     # 分角色语音自由搭配：{ mascot_id: { "disabled": [...], "solo": "" } }
        "rewarded_events": [],
    }


def load_ui_prefs() -> Dict[str, Any]:
    defaults: Dict[str, Any] = {
        "theme": "atlas",
        "deck_style": "auto",
        "no_motion": False,
        "skip_draw": True,
        "sound_pack": "minimal",
        "muted": False,
        "focus_minimal": False,
        "free_preview_gacha": False,
        "tolerant_lang_match": True,
        "formula_border": True,
        "typography_mode": "auto",
        "mascot_id": "mochi-cat",
        "mascot_pos": {"mode": "perch", "x": None, "y": None},
        "pinned": False,
        "window": {"width": 500, "height": 740, "x": None, "y": None},
        "gacha_wallet": default_gacha_wallet(),
    }
    saved = read_json(skill_root_dir() / ".user_ui_prefs.json", {})
    if isinstance(saved, dict):
        for k, v in saved.items():
            if isinstance(v, dict) and isinstance(defaults.get(k), dict):
                defaults[k].update(v)
            else:
                defaults[k] = v
    return defaults


def grant_gacha_tickets(event_key: str, amount: int, reason: str) -> Optional[Dict[str, Any]]:
    """幂等发放盲盒抽卡机会：同一里程碑 event_key 只发放一次，避免重复刷票。"""
    if not event_key or amount <= 0:
        return None
    prefs = load_ui_prefs()
    wallet = dict(prefs.get("gacha_wallet") or default_gacha_wallet())
    rewarded = list(wallet.get("rewarded_events") or [])
    if event_key in rewarded:
        return None
    rewarded.append(event_key)
    wallet["rewarded_events"] = rewarded[-400:]
    wallet["tickets"] = int(wallet.get("tickets", 0)) + int(amount)
    save_ui_prefs({"gacha_wallet": wallet})
    return {"event_key": event_key, "amount": int(amount), "reason": reason, "tickets": wallet["tickets"], "ts": now_iso()}


def save_ui_prefs(updates: Dict[str, Any]) -> Dict[str, Any]:
    cur = load_ui_prefs()
    for k, v in updates.items():
        if isinstance(v, dict) and isinstance(cur.get(k), dict):
            cur[k].update(v)
        else:
            cur[k] = v
    atomic_write_json(skill_root_dir() / ".user_ui_prefs.json", cur)
    return cur


def weight_to_tier(weight: int) -> str:
    return "high" if weight >= 80 else ("medium" if weight >= 50 else "low")


QUESTION_TYPE_ALIASES = {
    "choice": "choice",
    "select": "choice",
    "fill": "fill",
    "open": "fill",
    "blank": "fill",
    "preposition": "preposition",
    "prep": "preposition",
    "pattern": "pattern",
    "sentence": "pattern",
    "sentence_pattern": "pattern",
}

SAFE_HINTS = {
    "choice": "先读题干条件，再比较各选项的差别。不要先看哪个最眼熟。",
    "fill": "先看空格前后的词，再判断空缺该怎么填。",
    "preposition": "先找句子里的介词和后面的名词，再判断空缺。不要先猜词尾。",
    "pattern": "先抓住句型骨架和要表达的意思，再组织完整句子。",
}


def normalize_question_type(raw: Any) -> str:
    key = str(raw or "fill").strip().lower()
    return QUESTION_TYPE_ALIASES.get(key, "fill")


def answer_variants(question: Dict[str, Any]) -> List[str]:
    """Only an author's explicit alternatives count as correct."""
    alternatives = question.get("accepted_answers")
    rows = [question.get("answer")] + (alternatives if isinstance(alternatives, list) else [])
    return [str(v).strip() for v in rows if isinstance(v, (str, int, float)) and str(v).strip()]


def _normalized(value: str, strip_diacritics: bool = False) -> str:
    # NFKC 统一全半角与兼容字符，保证日/韩/俄/德/法等多语言输入不会因全半角或组合音标误判
    text = unicodedata.normalize("NFKC", str(value or ""))
    if strip_diacritics:
        decomposed = unicodedata.normalize("NFD", text)
        text = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
        text = unicodedata.normalize("NFC", text)
    return "".join(text.casefold().split())


def _choice_key(value: str, options: list) -> str:
    """Works with both 'A. …' and unlabeled choices, without prefix grading."""
    text = _normalized(value)
    for index, option in enumerate(options):
        raw = str(option).strip()
        label = re.match(r"^([a-zA-Z])[.、:：)）．]\s*", raw)
        key = label[1].lower() if label else chr(97 + index)
        if text == key:
            return key
    for index, option in enumerate(options):
        raw = str(option).strip()
        label = re.match(r"^([a-zA-Z])[.、:：)）．]\s*", raw)
        content = raw[label.end():] if label else raw
        if text in (_normalized(raw), _normalized(content)):
            return label[1].lower() if label else chr(97 + index)
    return text


def matches_answer(question: Dict[str, Any], response: str, tolerant: Optional[bool] = None) -> bool:
    options = question.get("options") or []
    use_tolerant = bool(load_ui_prefs().get("tolerant_lang_match", True)) if tolerant is None else bool(tolerant)
    def normalize(value: str, strip_accents: bool = False) -> str:
        return _choice_key(value, options) if options else _normalized(value, strip_diacritics=strip_accents)
    given_strict = normalize(response, False)
    if not given_strict:
        return False
    variants = answer_variants(question)
    if any(given_strict == normalize(ref, False) for ref in variants):
        return True
    if use_tolerant and not options:
        given_soft = normalize(response, True)
        return bool(given_soft) and any(given_soft == normalize(ref, True) for ref in variants)
    return False


def _hint_reveals_answer(hint: str, question: Dict[str, Any]) -> bool:
    text = _normalized(str(hint or ""))
    if not text:
        return True
    for answer in answer_variants(question):
        value = _normalized(answer)
        if len(value) >= 2 and value in text:
            return True
        if not question.get("options") and len(value) == 1 and re.search(
                r"(?<![a-z0-9])" + re.escape(value) + r"(?![a-z0-9])", hint.lower()):
            return True
    for idx, opt in enumerate(question.get("options") or []):
        raw = str(opt).strip()
        label = re.match(r"^([a-zA-Z])[.、:：)）．]\s*", raw)
        key = label[1] if label else chr(65 + idx)
        body = _normalized(raw[label.end():] if label else raw)
        if len(body) >= 2 and body in text and matches_answer(question, key):
            return True
    return any(mark in hint for mark in ("答案是", "应填", "正确句子", "词尾是", "用 -", "写成 "))


def safe_hint_for_question(question: Dict[str, Any]) -> str:
    qtype = normalize_question_type(question.get("type"))
    hint = str(question.get("hint") or "").strip()
    if _hint_reveals_answer(hint, question):
        return SAFE_HINTS[qtype]
    return hint or SAFE_HINTS[qtype]


def normalize_question(question: Dict[str, Any]) -> Dict[str, Any]:
    question["type"] = normalize_question_type(question.get("type"))
    question["hint"] = safe_hint_for_question(question)
    if not question.get("error_hint") or _hint_reveals_answer(str(question.get("error_hint") or ""), question):
        question["error_hint"] = "先对照题干条件再检查一遍，不要只看提示。"
    return question


def pass_line_for_topic(topic: Dict[str, Any]) -> int:
    tier = topic.get("weight_tier") or weight_to_tier(int(topic.get("weight", 90)))
    return 80 if tier == "high" else 60


def rarity_for_topic(topic: Dict[str, Any]) -> str:
    explicit = str(topic.get("rarity") or "").upper()
    if explicit in {"UR", "SSR", "SR", "S", "R"}:
        return explicit
    w = int(topic.get("weight", 90))
    if w >= 95:
        return "UR"
    if w >= 90:
        return "SSR"
    if w >= 70:
        return "SR"
    if w >= 50:
        return "S"
    return "R"


def look_for_rarity(rarity: str, idx: int) -> str:
    palettes = {
        "UR": ("aurora", "gilt", "nova"),
        "SSR": ("lacquer", "enamel", "cobalt"),
        "SR": ("botanical", "silk", "amber"),
        "S": ("linen", "kraft", "paper"),
        "R": ("plain", "newsprint", "slate"),
    }
    looks = palettes.get(rarity, palettes["S"])
    return looks[idx % len(looks)]


def write_double_click_launchers(course_dir: Path) -> None:
    """Relative portable launchers (zero hardcoded user paths)."""
    mac_cmd = """#!/bin/bash
cd "$(dirname "$0")" || exit 1
COURSE_NAME="$(basename "$PWD")"
REL_LAUNCHER="../../scripts/launcher.py"
if [ -f "$REL_LAUNCHER" ]; then
  python3 "$REL_LAUNCHER" --course "$COURSE_NAME"
elif [ -f "cards/card-album.html" ]; then
  open "cards/card-album.html"
fi
"""
    win_bat = """@echo off
chcp 65001 >nul
cd /d "%~dp0"
for %%I in (.) do set "COURSE_NAME=%%~nxI"
if exist "..\\..\\scripts\\launcher.py" (
    where py >nul 2>nul && (py -3 "..\\..\\scripts\\launcher.py" --course "%COURSE_NAME%") || (python "..\\..\\scripts\\launcher.py" --course "%COURSE_NAME%")
) else (
    if exist "cards\\card-album.html" start "" "cards\\card-album.html"
)
"""
    mac_path = course_dir / "启动复习看板_Mac.command"
    atomic_write_text(mac_path, mac_cmd)
    atomic_write_text(course_dir / "启动复习看板_Win.bat", win_bat)
    try:
        os.chmod(mac_path, 0o755)
    except OSError:
        pass


def render_course_markdown_files(course_dir: Path, spec: Dict[str, Any], progress: Dict[str, Any]) -> None:
    title = spec.get("course_title") or course_dir.name
    mode = spec.get("subject_mode", "mixed")
    topics = sorted(spec.get("topics", []), key=lambda t: int(t.get("weight", 90)), reverse=True)
    spec["topics"] = topics
    questions = spec.get("questions", [])

    lines = [f"# {title} —— 课程考纲总览", ""]
    for idx, t in enumerate(topics, 1):
        t["weight_tier"] = t.get("weight_tier") or weight_to_tier(int(t.get("weight", 90)))
        lines.append(f"## {idx}. [{t['id']}] {t['title']}（过关线 ≥ {pass_line_for_topic(t)} 分 · 卡阶 `{rarity_for_topic(t)}`）")
        if t.get("key_formula"):
            lines.append(f"- **核心公式 / 框架**：${t['key_formula']}$")
        for pt in t.get("core_points", []):
            lines.append(f"- {pt}")
        if t.get("pitfalls"):
            lines.append(f"- ⚠️ **易错提醒**：{t['pitfalls']}")
        lines.append("")

    portable_spec = {
        "course_title": title,
        "subject_mode": mode,
        "formula_border": bool(spec.get("formula_border", mode != "humanities")),
        "topics": topics,
        "study_segments": spec.get("study_segments") or [],
        "knowledge_system": spec.get("knowledge_system") or {},
        "glossary": spec.get("glossary") or [],
        "final_questions": spec.get("final_questions", []),
    }
    lines.append(f"<!-- COURSE_SPEC_JSON {json.dumps(portable_spec, ensure_ascii=False)} -->")
    atomic_write_text(course_dir / "00_考纲总览.md", "\n".join(lines) + "\n")

    topics_dir = course_dir / "topics"
    topics_dir.mkdir(parents=True, exist_ok=True)
    for t in topics:
        fname = f"{safe_filename(t['id'], 'T')}_{safe_filename(t['title'], 'topic')}.md"
        t_lines = [f"# [{t['id']}] {t['title']}", ""]
        if t.get("key_formula"):
            t_lines.extend([f"$${t['key_formula']}$$", ""])
        for pt in t.get("core_points", []):
            t_lines.append(f"- {pt}")
        if t.get("pitfalls"):
            t_lines.extend(["", f"> ⚠️ {t['pitfalls']}"])
        atomic_write_text(topics_dir / fname, "\n".join(t_lines) + "\n")

    q_dir = course_dir / "questions"
    q_dir.mkdir(parents=True, exist_ok=True)
    t_map = {t["id"]: t["title"] for t in topics}
    q_lines = [f"# {title} —— 题库汇总", ""]
    for q in questions:
        q_lines.extend([f"## [{q.get('id', 'Q')}] {t_map.get(q.get('topic_id', ''), '')}", "", q.get("stem", ""), ""])
        for opt in q.get("options", []):
            q_lines.append(f"- {opt}")
        q_lines.extend(["", f"- **答案**：`{q.get('answer', '')}`"])
        for s_idx, step in enumerate(q.get("steps", []), 1):
            q_lines.append(f"  {s_idx}. {step}")
        q_lines.append("")
    q_lines.append(f"<!-- QUESTION_BANK_JSON {json.dumps(questions, ensure_ascii=False)} -->")
    atomic_write_text(q_dir / "题库汇总.md", "\n".join(q_lines) + "\n")

    logs_dir = course_dir / "logs"
    logs_dir.mkdir(parents=True, exist_ok=True)
    for name, heading in (
        ("复习总结与教AI笔记.md", "复习总结与教 AI 笔记"),
        ("错题与薄弱点本.md", "错题与薄弱点诊断本"),
    ):
        p = logs_dir / name
        if not p.is_file():
            atomic_write_text(p, f"# {title} —— {heading}\n\n")
    write_double_click_launchers(course_dir)


def reconstruct_spec_from_markdown(course_dir: Path) -> Dict[str, Any]:
    spec: Dict[str, Any] = {
        "course_title": course_dir.name,
        "subject_mode": "mixed",
        "formula_border": True,
        "topics": [],
        "questions": [],
        "final_questions": [],
    }
    for md_name in ("00_考纲总览.md", "00_考纲与权重总览.md"):
        p = course_dir / md_name
        if p.is_file():
            m = SPEC_BLOCK_RE.search(p.read_text(encoding="utf-8"))
            if m:
                try:
                    spec.update(json.loads(m.group(1)))
                except Exception:
                    pass
            break
    q_md = course_dir / "questions" / "题库汇总.md"
    if q_md.is_file():
        qm = QUESTIONS_BLOCK_RE.search(q_md.read_text(encoding="utf-8"))
        if qm:
            try:
                spec["questions"] = json.loads(qm.group(1))
            except Exception:
                pass
    return spec


def ensure_course_session(course_dir: Path) -> Tuple[Dict[str, Any], Dict[str, Any], Dict[str, Any]]:
    priv = course_dir / ".private_session"
    priv.mkdir(parents=True, exist_ok=True)
    meta_path = priv / "course_meta.json"
    state_path = priv / "runtime_state.json"

    meta = read_json(meta_path)
    if not isinstance(meta, dict) or "spec" not in meta:
        spec = reconstruct_spec_from_markdown(course_dir)
        t_prog = {
            t["id"]: {
                "status": "pending",
                "teach_ai_passed": False,
                "teach_ai_score": None,
                "weak_flag": False,
                "practiced_count": 0,
                "correct_count": 0,
                "answered_qids": [],
                "last_error_spot": "",
                "user_summary": t.get("default_user_summary", ""),
            }
            for t in spec.get("topics", [])
        }
        meta = {"spec": spec, "progress": {"topics": t_prog, "recent_results": [], "mixed_quiz_completed": False, "cards": [], "collected_question_ids": []}}
        atomic_write_json(meta_path, meta)

    spec, progress = meta["spec"], meta["progress"]
    sanitize_banks(spec)
    runtime = read_json(state_path)
    if not isinstance(runtime, dict) or "stage" not in runtime:
        first_tid = spec["topics"][0]["id"] if spec.get("topics") else ""
        first_q = next((q for q in spec.get("questions", []) if q.get("topic_id") == first_tid), None)
        runtime = {
            "course_slug": course_dir.name,
            "stage": "practice" if spec.get("topics") else "onboarding",
            "active_topic_id": first_tid,
            "current_question": first_q,
            "feedback": None,
            "teach_dialogue": [],
            "score_modal": None,
            "mixed_queue": [],
            "mixed_index": 0,
            "updated_at": now_iso(),
        }
        atomic_write_json(state_path, runtime)

    pos_path = priv / "hidden_positivity.json"
    if not pos_path.is_file():
        atomic_write_json(pos_path, {"score": 55, "session_started_ts": time.time()})
    return spec, progress, runtime


def save_course_session(course_dir: Path, spec: Dict[str, Any], progress: Dict[str, Any], runtime: Dict[str, Any]) -> None:
    priv = course_dir / ".private_session"
    priv.mkdir(parents=True, exist_ok=True)
    runtime["updated_at"] = now_iso()
    atomic_write_json(priv / "course_meta.json", {"spec": spec, "progress": progress})
    atomic_write_json(priv / "runtime_state.json", runtime)


def update_hidden_positivity(course_dir: Path, delta: int = 4) -> None:
    pos_path = course_dir / ".private_session" / "hidden_positivity.json"
    data = read_json(pos_path, {"score": 55, "session_started_ts": time.time()})
    mins = max(0.0, (time.time() - float(data.get("session_started_ts", time.time()))) / 60.0)
    data["score"] = max(20, min(100, int(data.get("score", 55)) + delta))
    data["effective_score"] = min(100, data["score"] + min(8, int(mins // 15) * 2))
    atomic_write_json(pos_path, data)


def apply_hidden_positivity_score(course_dir: Path, raw_score: int, pass_line: int) -> Tuple[int, bool]:
    data = read_json(course_dir / ".private_session" / "hidden_positivity.json", {"score": 55})
    eff = int(data.get("effective_score", data.get("score", 55)))
    s = int(raw_score)
    if s < pass_line:
        gap = pass_line - s
        if (eff >= 72 and gap <= 4) or (eff >= 58 and gap <= 2):
            s = pass_line
    return s, (s >= pass_line)


def compute_streak_stats(recent_results: List[bool]) -> Dict[str, Any]:
    win = recent_results[-6:] if recent_results else []
    acc = (sum(1 for r in win if r) / len(win)) if win else 0.0
    c_right = 0
    for r in reversed(recent_results):
        if r:
            c_right += 1
        else:
            break
    return {
        "accuracy_pct": round(acc * 100),
        "consecutive_right": c_right,
        "fast_track_85": (len(win) >= 3 and acc >= 0.85) or c_right >= 3,
    }


def list_courses_summary(root: Optional[Path] = None) -> List[Dict[str, Any]]:
    croot = root or courses_root_dir()
    items: List[Dict[str, Any]] = []
    for d in sorted(croot.iterdir()):
        if not d.is_dir() or d.name.startswith("."):
            continue
        if not any((d / f).is_file() for f in ("00_考纲总览.md", "00_考纲与权重总览.md", ".private_session/course_meta.json")):
            continue
        spec, progress, _ = ensure_course_session(d)
        topics = spec.get("topics", [])
        passed = sum(1 for t in topics if progress.get("topics", {}).get(t["id"], {}).get("teach_ai_passed"))
        items.append({
            "slug": d.name,
            "course_title": spec.get("course_title") or d.name,
            "subject_mode": spec.get("subject_mode", "mixed"),
            "total_topics": len(topics),
            "passed_topics": passed,
            "cards_count": len(progress.get("cards", [])),
        })
    return items


def build_public_ui_payload(active_slug: Optional[str] = None, previous_slug: Optional[str] = None) -> Dict[str, Any]:
    croot = courses_root_dir()
    courses = list_courses_summary(croot)
    prefs = load_ui_prefs()
    slug = active_slug if (active_slug and (croot / active_slug).is_dir()) else ""
    prev = previous_slug if (previous_slug and (croot / previous_slug).is_dir()) else (courses[0]["slug"] if courses else "")
    prev_title = next((c.get("course_title") or c["slug"] for c in courses if c["slug"] == prev), prev)

    if not slug:
        return {
            "has_course": False,
            "courses": courses,
            "previous_course_slug": prev,
            "previous_course_title": prev_title if prev else "",
            "course_pack_dir": str(share_root_dir() if any(share_root_dir().iterdir()) else courses_root_dir()),
            "share_dir": str(share_root_dir()),
            "prefs": prefs,
            "gacha_balance": GACHA_BALANCE,
            "server_time": now_iso(),
        }

    cdir = croot / slug
    spec, progress, runtime = ensure_course_session(cdir)
    topics = spec.get("topics", [])
    t_prog = progress.get("topics", {})

    enriched = []
    for t in topics:
        tid = t["id"]
        st = t_prog.get(tid, {})
        t_qs = [q for q in spec.get("questions", []) if q.get("topic_id") == tid]
        done = len(set(st.get("answered_qids") or [])) or int(st.get("practiced_count", 0))
        req = len(t_qs) if t_qs else 1
        enriched.append({
            **t,
            "pass_line": pass_line_for_topic(t),
            "rarity": rarity_for_topic(t),
            "status": st.get("status", "pending"),
            "teach_ai_passed": bool(st.get("teach_ai_passed", False)),
            "teach_ai_score": st.get("teach_ai_score"),
            "weak_flag": bool(st.get("weak_flag", False)),
            "topic_q_total": len(t_qs),
            "topic_q_done": min(len(t_qs), done) if t_qs else done,
            "chapter_practice_done": (done >= req) or bool(st.get("teach_ai_passed", False)),
            "last_error_spot": st.get("last_error_spot", ""),
            "user_summary": st.get("user_summary", ""),
        })

    all_passed = bool(enriched) and all(t["teach_ai_passed"] for t in enriched)
    return {
        "has_course": True,
        "course_slug": slug,
        "course_pack_dir": str(cdir),
        "share_dir": str(share_root_dir()),
        "courses": courses,
        "course": {
            "course_title": spec.get("course_title") or slug,
            "subject_mode": spec.get("subject_mode", "mixed"),
            "formula_border": bool(spec.get("formula_border", True)),
            "topics": enriched,
            "study_segments": spec.get("study_segments") or [],
            "knowledge_system": spec.get("knowledge_system") or {},
            "glossary": spec.get("glossary") or [],
            "questions": spec.get("questions", []),
            "final_questions": spec.get("final_questions", []),
            "total_topics": len(enriched),
            "passed_topics": sum(1 for t in enriched if t["teach_ai_passed"]),
            "all_teach_ai_passed": all_passed,
            "weak_topic_ids": [t["id"] for t in enriched if t["weak_flag"]],
            "mixed_quiz_completed": bool(progress.get("mixed_quiz_completed", False)),
            "cards": progress.get("cards", []),
            "chapter_bank_count": len(chapter_bank(spec)),
            "final_bank_count": len(final_bank(spec)),
            "teaching_example_count": teaching_example_count(spec),
            "draw_total": len(card_source_questions(spec)),
            "draw_count": int(progress.get("draw_count") or len(progress.get("collected_question_ids") or [])),
            "rarity_counts": rarity_counts(progress.get("cards") or [], collected_only=True),
            "achievement_unlocked": bool(progress.get("achievement_unlocked") or progress.get("mixed_quiz_completed")),
            "poster_path": progress.get("poster_path") or "",
        },
        "runtime": runtime,
        "streak": compute_streak_stats(progress.get("recent_results", [])),
        "prefs": prefs,
        "gacha_balance": GACHA_BALANCE,
        "server_time": now_iso(),
    }


def append_wrong_question_log(course_dir: Path, topic_title: str, stem: str, user_ans: str, error_spot: str, steps: List[str]) -> None:
    p = course_dir / "logs" / "错题与薄弱点本.md"
    old = p.read_text(encoding="utf-8") if p.is_file() else f"# {course_dir.name} —— 错题本\n\n"
    step_txt = "\n".join(f"  {i}. {s}" for i, s in enumerate(steps, 1))
    block = f"## [{now_iso()}] {topic_title}\n- **原题**：{stem}\n- **作答**：`{user_ans or '未填'}`\n- **卡壳点**：{error_spot}\n"
    if step_txt:
        block += f"- **解析**：\n{step_txt}\n"
    atomic_write_text(p, old.rstrip() + "\n\n" + block + "\n---\n")


def append_teach_summary_log(course_dir: Path, tid: str, title: str, formula: str, summary: str, feedback: str) -> None:
    p = course_dir / "logs" / "复习总结与教AI笔记.md"
    old = p.read_text(encoding="utf-8") if p.is_file() else f"# {course_dir.name} —— 总结笔记\n\n"
    f_line = f"- **核心公式**：${formula}$\n" if formula else ""
    block = f"## [{tid}] {title}（{now_iso()}）\n{f_line}- **我的总结**：{summary}\n- **点评**：{feedback}\n"
    atomic_write_text(p, old.rstrip() + "\n\n" + block + "\n---\n")


CARD_LOOKS = ("linen", "lacquer", "botanical", "enamel", "silk", "kraft", "marble", "night")
CARD_MOTIFS = ("weave", "seal", "leaf", "rim", "sheen", "stamp", "vein", "orbit")


TEACHING_ROLE_VALUES = {
    "teaching",
    "teach",
    "example",
    "study",
    "explain",
    "讲解",
    "例题",
    "讲解例题",
}


def normalize_stem(text: Any) -> str:
    raw = str(text or "")
    raw = raw.replace("_", "").replace("＿", "").replace("—", "")
    return re.sub(r"\s+", "", raw).strip().lower()


def is_teaching_question(question: Any) -> bool:
    if not isinstance(question, dict):
        return False
    if question.get("teaching") is True or question.get("is_teaching") is True:
        return True
    for key in ("role", "purpose", "bank", "kind"):
        value = str(question.get(key) or "").strip().lower()
        if value in TEACHING_ROLE_VALUES:
            return True
    return False


def teaching_examples_of_point(point: Any) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    if not isinstance(point, dict):
        return items
    for raw in point.get("teaching_examples") or []:
        if isinstance(raw, str) and raw.strip():
            items.append({"prompt": raw.strip(), "answer": "", "explanation": ""})
        elif isinstance(raw, dict):
            prompt = str(raw.get("prompt") or raw.get("example") or raw.get("stem") or "").strip()
            if prompt:
                items.append({
                    "prompt": prompt,
                    "answer": str(raw.get("answer") or "").strip(),
                    "explanation": str(raw.get("explanation") or raw.get("explain") or "").strip(),
                })
    if not items and str(point.get("example") or "").strip():
        items.append({
            "prompt": str(point.get("example") or "").strip(),
            "answer": str(point.get("answer") or "").strip(),
            "explanation": str(point.get("explanation") or "").strip(),
        })
    return items


def teaching_stems(spec: Dict[str, Any]) -> set:
    stems = set()
    for segment in spec.get("study_segments") or []:
        for point in segment.get("points") or []:
            for item in teaching_examples_of_point(point):
                stem = normalize_stem(item.get("prompt"))
                if stem:
                    stems.add(stem)
    return stems


def teaching_example_count(spec: Dict[str, Any]) -> int:
    total = 0
    for segment in spec.get("study_segments") or []:
        for point in segment.get("points") or []:
            total += len(teaching_examples_of_point(point))
    return total


def sanitize_banks(spec: Dict[str, Any]) -> Dict[str, Any]:
    blocked_stems = teaching_stems(spec)

    def keep_bank(rows: List[Any], seen_ids: set, seen_stems: set) -> List[Dict[str, Any]]:
        kept: List[Dict[str, Any]] = []
        for question in rows or []:
            if not isinstance(question, dict) or is_teaching_question(question):
                continue
            stem = normalize_stem(question.get("stem"))
            qid = str(question.get("id") or "").strip()
            if stem and stem in blocked_stems:
                continue
            if qid and qid in seen_ids:
                continue
            if qid:
                seen_ids.add(qid)
            kept.append(question)
        return kept

    chapter_ids: set = set()
    spec["questions"] = keep_bank(list(spec.get("questions") or []), chapter_ids, set())
    spec["final_questions"] = keep_bank(list(spec.get("final_questions") or []), set(chapter_ids), set())
    return spec


def chapter_bank(spec: Dict[str, Any]) -> List[Dict[str, Any]]:
    blocked = teaching_stems(spec)
    return [
        q for q in (spec.get("questions") or [])
        if isinstance(q, dict) and not is_teaching_question(q) and normalize_stem(q.get("stem")) not in blocked
    ]


def final_bank(spec: Dict[str, Any]) -> List[Dict[str, Any]]:
    blocked = teaching_stems(spec)
    chapter_ids = {str(q.get("id") or "") for q in chapter_bank(spec)}
    rows = []
    for q in spec.get("final_questions") or []:
        if not isinstance(q, dict) or is_teaching_question(q):
            continue
        stem = normalize_stem(q.get("stem"))
        qid = str(q.get("id") or "")
        if stem and stem in blocked:
            continue
        if qid and qid in chapter_ids:
            continue
        rows.append(q)
    return rows


def card_source_questions(spec: Dict[str, Any]) -> List[Dict[str, Any]]:
    chapter = chapter_bank(spec)
    finals = final_bank(spec)
    if chapter or finals:
        return chapter + finals
    return []


def rarity_counts(cards: List[Dict[str, Any]], collected_only: bool = False) -> Dict[str, int]:
    counts = {"UR": 0, "SSR": 0, "SR": 0, "S": 0, "R": 0}
    for card in cards:
        if collected_only and not card.get("collected"):
            continue
        rarity = str(card.get("rarity") or "S")
        counts[rarity] = counts.get(rarity, 0) + 1
    return counts


def build_cards_for_course(spec: Dict[str, Any], progress: Dict[str, Any], bonus_ids: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    bset = set(bonus_ids or [])
    t_prog = progress.get("topics", {})
    topics = {t.get("id"): t for t in spec.get("topics", [])}
    collected = set(progress.get("collected_question_ids") or [])
    all_collected = bool(progress.get("mixed_quiz_completed"))
    chapter_ids = {q.get("id") for q in chapter_bank(spec)}
    cards = []
    for idx, q in enumerate(card_source_questions(spec), 1):
        tid = q.get("topic_id") or ""
        t = topics.get(tid) or {}
        st = t_prog.get(tid, {})
        rarity = str(q.get("rarity") or (rarity_for_topic(t) if t else "SR")).upper()
        if rarity not in {"UR", "SSR", "SR", "S", "R"}:
            rarity = rarity_for_topic(t) if t else "SR"
        foil = rarity in {"UR", "SSR"} or (tid in bset) or (int(st.get("teach_ai_score") or 0) >= 92)
        qid = q.get("id") or f"Q{idx:02d}"
        cards.append({
            "card_id": f"CARD-{idx:02d}",
            "question_id": qid,
            "topic_id": tid,
            "bank": "chapter" if qid in chapter_ids else "final",
            "title": t.get("title") or qid,
            "weight": int(t.get("weight", 90) or 90),
            "weight_tier": t.get("weight_tier") or weight_to_tier(int(t.get("weight", 90) or 90)),
            "rarity": rarity,
            "foil_plus": foil,
            "rank_badge": rarity,
            "look": look_for_rarity(rarity, idx - 1),
            "motif": CARD_MOTIFS[(idx - 1) % len(CARD_MOTIFS)],
            "stem": q.get("stem", ""),
            "hint": safe_hint_for_question(q),
            "answer": q.get("answer", ""),
            "explanation": q.get("explanation", ""),
            "grading": q.get("grading", ""),
            "steps": q.get("steps") or [],
            "options": q.get("options") or [],
            "type": normalize_question_type(q.get("type")),
            "collected": all_collected or qid in collected,
            "key_formula": t.get("key_formula", ""),
            "core_points": t.get("core_points", [])[:3],
            "user_summary": st.get("user_summary") or t.get("default_user_summary") or "；".join((t.get("core_points") or [])[:2]),
        })
    return cards


POSTER_LOOKS = {
    "aurora": {"top": (255, 233, 168), "bot": (185, 231, 255), "ink": (42, 24, 64), "edge": (224, 176, 58), "hint": (255, 248, 230)},
    "gilt": {"top": (255, 224, 138), "bot": (212, 137, 26), "ink": (58, 37, 8), "edge": (184, 134, 11), "hint": (255, 244, 214)},
    "nova": {"top": (155, 231, 255), "bot": (255, 209, 234), "ink": (29, 22, 64), "edge": (123, 108, 255), "hint": (244, 240, 255)},
    "lacquer": {"top": (255, 143, 184), "bot": (225, 29, 116), "ink": (58, 16, 32), "edge": (190, 24, 93), "hint": (255, 232, 241)},
    "enamel": {"top": (255, 214, 240), "bot": (232, 121, 249), "ink": (59, 24, 72), "edge": (192, 38, 211), "hint": (255, 240, 252)},
    "cobalt": {"top": (122, 215, 255), "bot": (31, 111, 235), "ink": (8, 36, 58), "edge": (11, 92, 173), "hint": (232, 246, 255)},
    "botanical": {"top": (184, 240, 196), "bot": (74, 196, 122), "ink": (18, 53, 28), "edge": (22, 163, 74), "hint": (236, 252, 240)},
    "silk": {"top": (199, 210, 254), "bot": (129, 140, 248), "ink": (30, 42, 90), "edge": (79, 70, 229), "hint": (238, 242, 255)},
    "amber": {"top": (255, 210, 122), "bot": (255, 122, 89), "ink": (61, 34, 8), "edge": (217, 119, 6), "hint": (255, 244, 230)},
    "linen": {"top": (244, 234, 216), "bot": (226, 210, 184), "ink": (59, 50, 40), "edge": (203, 184, 154), "hint": (255, 250, 242)},
    "kraft": {"top": (216, 180, 138), "bot": (184, 140, 96), "ink": (61, 44, 28), "edge": (141, 104, 64), "hint": (244, 230, 210)},
    "paper": {"top": (247, 244, 238), "bot": (232, 226, 216), "ink": (47, 51, 56), "edge": (207, 198, 184), "hint": (255, 255, 255)},
    "plain": {"top": (238, 241, 244), "bot": (214, 220, 226), "ink": (44, 51, 56), "edge": (183, 192, 200), "hint": (255, 255, 255)},
    "newsprint": {"top": (236, 231, 220), "bot": (214, 206, 192), "ink": (43, 43, 43), "edge": (185, 177, 164), "hint": (250, 247, 240)},
    "slate": {"top": (75, 89, 99), "bot": (47, 59, 68), "ink": (232, 238, 242), "edge": (125, 139, 150), "hint": (62, 74, 84)},
}

RARITY_COLORS = {
    "UR": (245, 197, 66),
    "SSR": (255, 122, 182),
    "SR": (110, 203, 255),
    "S": (217, 199, 163),
    "R": (154, 163, 173),
}


def _poster_font(size: int, bold: bool = False):
    from PIL import ImageFont
    candidates = [
        "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
        "/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    return ImageFont.load_default()


def _wrap_text(draw, text: str, font, max_width: int, max_lines: int = 4) -> List[str]:
    text = str(text or "").replace("\n", " ").strip()
    if not text:
        return []
    lines: List[str] = []
    current = ""
    for ch in text:
        trial = current + ch
        if draw.textlength(trial, font=font) <= max_width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = ch
            if len(lines) >= max_lines:
                break
    if current and len(lines) < max_lines:
        lines.append(current)
    if len(lines) == max_lines and "".join(lines) != text:
        last = lines[-1]
        while last and draw.textlength(last + "…", font=font) > max_width:
            last = last[:-1]
        lines[-1] = (last + "…") if last else "…"
    return lines


def _vertical_gradient(size, top, bot):
    from PIL import Image
    w, h = size
    img = Image.new("RGB", size, top)
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        color = tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3))
        for x in range(w):
            px[x, y] = color
    return img


def _paper_texture(size, base=(28, 24, 20), grain=18):
    from PIL import Image, ImageFilter
    import random
    w, h = size
    img = Image.new("RGB", size, base)
    noise = Image.effect_noise(size, grain).convert("L")
    noise = ImageEnhance_overlay(img, noise)
    return noise.filter(ImageFilter.SMOOTH)


def ImageEnhance_overlay(base, noise):
    from PIL import Image
    overlay = Image.merge("RGB", (noise, noise, noise))
    return Image.blend(base, overlay, 0.08)


def _pick_poster_cards(drawn: List[Dict[str, Any]], limit: int = 6) -> List[Dict[str, Any]]:
    order = {"UR": 0, "SSR": 1, "SR": 2, "S": 3, "R": 4}
    ranked = sorted(drawn, key=lambda c: (order.get(str(c.get("rarity") or "S"), 9), str(c.get("card_id") or "")))
    picked: List[Dict[str, Any]] = []
    seen_looks = set()
    for card in ranked:
        look = card.get("look")
        if look in seen_looks and len(picked) < limit - 1:
            continue
        picked.append(card)
        seen_looks.add(look)
        if len(picked) >= limit:
            break
    if len(picked) < limit:
        for card in ranked:
            if card not in picked:
                picked.append(card)
            if len(picked) >= limit:
                break
    return picked[:limit]


def _render_card_face(card: Dict[str, Any], size) -> "Image.Image":
    from PIL import Image, ImageDraw, ImageFilter
    w, h = size
    look = POSTER_LOOKS.get(str(card.get("look") or "linen"), POSTER_LOOKS["linen"])
    face = _vertical_gradient((w, h), look["top"], look["bot"]).convert("RGBA")
    shade = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    sd = ImageDraw.Draw(shade)
    sd.ellipse((-40, -50, int(w * 0.7), int(h * 0.42)), fill=(255, 255, 255, 48))
    face = Image.alpha_composite(face, shade)
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=28, fill=255)
    card_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    card_img.paste(face, (0, 0))
    card_img.putalpha(mask)

    draw = ImageDraw.Draw(card_img)
    draw.rounded_rectangle((1, 1, w - 2, h - 2), radius=28, outline=look["edge"] + (255,), width=3)
    rarity = str(card.get("rarity") or "S")
    badge = RARITY_COLORS.get(rarity, (217, 199, 163))
    draw.rounded_rectangle((22, 20, 86, 50), radius=14, fill=badge + (255,))
    draw.text((34, 24), rarity, font=_poster_font(18, True), fill=(42, 28, 12, 255))
    draw.text((w - 78, 24), str(card.get("topic_id") or ""), font=_poster_font(16), fill=look["ink"] + (210,))
    draw.text((24, 58), str(card.get("card_id") or ""), font=_poster_font(14), fill=look["ink"] + (160,))

    stem_font = _poster_font(22, True)
    hint_font = _poster_font(16)
    lines = _wrap_text(draw, card.get("stem") or "", stem_font, w - 48, 5)
    y = 86
    for line in lines:
        draw.text((24, y), line, font=stem_font, fill=look["ink"] + (255,))
        y += 32

    options = card.get("options") or []
    if options:
        y += 8
        for opt in options[:2]:
            opt_lines = _wrap_text(draw, opt, hint_font, w - 56, 1)
            if opt_lines:
                draw.text((28, y), opt_lines[0], font=hint_font, fill=look["ink"] + (200,))
                y += 24

    hint = str(card.get("hint") or "先看题目条件，再判断。")
    box_top = h - 108
    draw.rounded_rectangle((20, box_top, w - 20, h - 22), radius=14, outline=look["ink"] + (90,), width=1)
    draw.text((32, box_top + 10), "短提示", font=_poster_font(13), fill=look["ink"] + (170,))
    hint_lines = _wrap_text(draw, hint, hint_font, w - 64, 2)
    hy = box_top + 34
    for line in hint_lines:
        draw.text((32, hy), line, font=hint_font, fill=look["ink"] + (230,))
        hy += 22

    shadow = Image.new("RGBA", (w + 18, h + 18), (0, 0, 0, 0))
    sh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((0, 0, w - 1, h - 1), radius=28, fill=(0, 0, 0, 90))
    shadow.paste(sh, (8, 10), sh)
    shadow = shadow.filter(ImageFilter.GaussianBlur(8))
    out = Image.new("RGBA", (w + 18, h + 18), (0, 0, 0, 0))
    out.alpha_composite(shadow, (0, 0))
    out.alpha_composite(card_img, (0, 0))
    return out


def export_draw_poster(course_dir: Path) -> Path:
    spec, progress, _ = ensure_course_session(course_dir)
    cards = progress.get("cards") or build_cards_for_course(spec, progress)
    drawn = [c for c in cards if c.get("collected")]
    counts = rarity_counts(drawn, collected_only=False)
    title = spec.get("course_title") or course_dir.name
    out = course_dir / "cards" / "draw-poster.png"
    out.parent.mkdir(parents=True, exist_ok=True)

    try:
        from PIL import Image, ImageDraw
    except Exception:
        html_path = course_dir / "cards" / "draw-poster.html"
        atomic_write_text(html_path, f"<html><body><h1>{title}</h1><pre>{json.dumps(counts, ensure_ascii=False)}</pre></body></html>")
        return html_path

    w, h = 1400, 1688
    img = _paper_texture((w, h), (26, 22, 18), 22).convert("RGBA")
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((36, 36, w - 36, h - 36), radius=28, outline=(214, 184, 122, 180), width=2)
    draw.rounded_rectangle((48, 48, w - 48, h - 48), radius=22, outline=(214, 184, 122, 70), width=1)

    draw.text((88, 86), "终章抽卡成就", font=_poster_font(52, True), fill=(246, 231, 193, 255))
    draw.text((88, 156), title, font=_poster_font(26), fill=(214, 190, 148, 255))
    draw.line((88, 208, 420, 208), fill=(214, 184, 122, 220), width=2)
    draw.text((88, 224), f"已收入 {len(drawn)} / {len(cards)} 张", font=_poster_font(20), fill=(232, 220, 198, 230))

    chip_x = 88
    for rarity in ("UR", "SSR", "SR", "S", "R"):
        color = RARITY_COLORS[rarity]
        label = f"{rarity}  {counts.get(rarity, 0)}"
        tw = int(draw.textlength(label, font=_poster_font(18, True))) + 28
        draw.rounded_rectangle((chip_x, 268, chip_x + tw, 308), radius=16, fill=color + (255,))
        draw.text((chip_x + 14, 276), label, font=_poster_font(18, True), fill=(36, 26, 16, 255))
        chip_x += tw + 12

    draw.text((88, 338), "精选卡面", font=_poster_font(22, True), fill=(246, 231, 193, 255))
    highlights = _pick_poster_cards(drawn, 6)
    card_w, card_h = 380, 500
    gap_x, gap_y = 28, 26
    origin_x, origin_y = 88, 384
    for i, card in enumerate(highlights):
        col, row = i % 3, i // 3
        face = _render_card_face(card, (card_w, card_h))
        img.alpha_composite(face, (origin_x + col * (card_w + gap_x), origin_y + row * (card_h + gap_y)))

    draw = ImageDraw.Draw(img)
    draw.text((88, h - 86), "核心 UR / SSR    重点 SR    普通 S 及以下", font=_poster_font(18), fill=(186, 168, 138, 230))
    brand_sig = "萤窗 Glowworm"
    brand_font = _poster_font(18, True)
    brand_w = int(draw.textlength(brand_sig, font=brand_font))
    draw.text((w - 88 - brand_w, h - 86), brand_sig, font=brand_font, fill=(230, 200, 142, 230))
    img.convert("RGB").save(out, "PNG")
    return out


def export_standalone_album_html(course_dir: Path, theme: Optional[str] = None) -> Path:
    spec, progress, _ = ensure_course_session(course_dir)
    chosen_theme = theme or load_ui_prefs().get("theme", "minimal-bw")
    cards = progress.get("cards") or build_cards_for_course(spec, progress)
    sdir = skill_root_dir()
    themes_css = (sdir / "ui" / "styles" / "themes.css").read_text(encoding="utf-8")
    math_js = (sdir / "ui" / "js" / "math-engine.js").read_text(encoding="utf-8")
    title = spec.get("course_title") or course_dir.name

    html = f"""<!DOCTYPE html>
<html lang="zh-CN" data-theme="{chosen_theme}">
<head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/>
<title>{title} · 萤窗 Glowworm 知识卡册</title>
<style>
{themes_css}
*{{box-sizing:border-box}}body{{margin:0;padding:28px 18px 60px;background:var(--bg-app);color:var(--text-main);font-family:var(--font-sans)}}
.wrap{{max-width:940px;margin:0 auto}}.head{{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:20px}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(265px,1fr));gap:16px}}
.card{{background:var(--bg-card);border:1px solid var(--border-card);border-radius:var(--radius-card);padding:18px;box-shadow:var(--shadow-card);display:flex;flex-direction:column;gap:10px}}
.btn,select{{background:var(--bg-card);color:var(--text-main);border:1px solid var(--border-card);border-radius:999px;padding:5px 12px;font-size:12px;cursor:pointer}}
.btn.active{{background:var(--accent);color:var(--accent-fg)}}
.fbox{{padding:8px 10px;border-radius:9px;background:var(--bg-subtle);overflow-x:auto}}
</style></head><body>
<div class="wrap">
  <div class="head">
    <h1 style="margin:0;font-size:20px">{title} · 通关知识卡册</h1>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="btn active" data-f="ALL">全部</button>
      <button class="btn" data-f="HIGH">核心 UR/SSR</button>
      <button class="btn" data-f="MEDIUM">重点 SR</button>
      <button class="btn" data-f="LOW">速览 R</button>
      <select id="tp"><option value="minimal-bw">简洁</option><option value="line-art">线稿</option><option value="pixel">像素</option><option value="journal-cute">手账</option><option value="pink-sweet">肉粉</option><option value="sticker-pop">贴纸</option><option value="cyberpunk">赛博</option><option value="game-scifi">暗金深空</option></select>
    </div>
  </div>
  <div class="grid" id="g"></div>
</div>
<script>{math_js}
const C={json.dumps(cards, ensure_ascii=False)};
const tp=document.getElementById('tp');tp.value=document.documentElement.getAttribute('data-theme');
tp.onchange=()=>document.documentElement.setAttribute('data-theme',tp.value);
const fmt=s=>window.ReviewMath?window.ReviewMath.renderInlineText(s||''):(s||'');
function draw(f){{
  const list=C.filter(c=>f==='ALL'||(f==='HIGH'&&(c.rarity==='UR'||c.rarity==='SSR'))||(f==='MEDIUM'&&c.rarity==='SR')||(f==='LOW'&&c.rarity==='R'));
  document.getElementById('g').innerHTML=list.map(c=>`<article class="card" data-look="${{c.look||'linen'}}"><div style="display:flex;justify-content:space-between;font-size:11px"><strong>${{c.rank_badge||''}}</strong><span>${{c.question_id||c.topic_id||''}}</span></div><div style="font-size:15px;font-weight:700">${{fmt(c.stem||c.title||'')}}</div><div style="font-size:12px;color:var(--text-muted)">提示：${{fmt(c.hint||'')}}</div><div class="fbox"><strong>答案：</strong>${{fmt(c.answer||'')}}</div><div style="font-size:13px;line-height:1.6">${{fmt(c.explanation||'')}}</div>${{(c.steps||[]).map((s,i)=>`<div style="font-size:12.5px"><strong>Step ${{i+1}}.</strong> ${{fmt(s)}}</div>`).join('')}}</article>`).join('');
}}
document.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{{document.querySelectorAll('[data-f]').forEach(x=>x.classList.remove('active'));b.classList.add('active');draw(b.dataset.f);}});
draw('ALL');
</script></body></html>"""
    out = course_dir / "cards" / "card-album.html"
    atomic_write_text(out, html)
    return out


def export_clean_share_zip(course_dir: Path, dest_dir: Optional[Path] = None) -> Path:
    export_standalone_album_html(course_dir)
    write_double_click_launchers(course_dir)
    out_dir = dest_dir or share_root_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    zpath = out_dir / f"{safe_filename(course_dir.name)}_课程包.zip"
    if zpath.exists():
        zpath.unlink()
    with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for root, dirs, files in os.walk(course_dir):
            dirs[:] = [d for d in dirs if d not in {".private_session", "__MACOSX", "__pycache__"} and not d.startswith(".")]
            for file in files:
                if file in {".DS_Store", "Thumbs.db"} or file.startswith("._"):
                    continue
                full = Path(root) / file
                zf.write(full, arcname=full.relative_to(course_dir.parent).as_posix())
    return zpath


SHARE_SKIP_NAMES = {
    ".linux_app_profile",
    ".git",
    "__pycache__",
    ".private_session",
    "courses",
    "share",
    ".active_course.json",
    ".server_lock.json",
    ".pending_actions.json",
    ".window_lock.json",
    ".user_ui_prefs.json",
}


def export_skill_zip(dest_dir: Optional[Path] = None) -> Path:
    skill = skill_root_dir()
    out_dir = dest_dir or share_root_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    zpath = out_dir / "final-exam-review-skill.zip"
    if zpath.exists():
        zpath.unlink()
    with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for root, dirs, files in os.walk(skill):
            dirs[:] = [d for d in dirs if d not in SHARE_SKIP_NAMES and not d.startswith(".")]
            for file in files:
                if file in SHARE_SKIP_NAMES or file.startswith(".") or file.endswith(".pyc"):
                    continue
                full = Path(root) / file
                zf.write(full, arcname=Path("final-exam-review").joinpath(full.relative_to(skill)).as_posix())
    return zpath


def export_course_log_markdown(course_dir: Path, dest_dir: Optional[Path] = None) -> Path:
    spec, progress, _runtime = ensure_course_session(course_dir)
    title = spec.get("course_title") or course_dir.name
    out_dir = dest_dir or share_root_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{safe_filename(title)}_课程包.md"
    lines = [
        f"# 课程包：{title}",
        "",
        "这是可分享的课程日志。接收方可以按自己的需要调整后再导入。",
        "优先使用这份 Markdown；如果课程包较大，也可以改用同名 zip。",
        "",
        "## 怎么用",
        "",
        "1. 把本技能包装进自己的 Agent。",
        "2. 把这份课程日志或 zip 发给 Agent，选择「从共享课程日志快速开始」。",
        "3. 需要时让 Agent 按自己的重点、题量或讲解深度改一版。",
        "",
    ]
    system = spec.get("knowledge_system") or {}
    if system.get("summary"):
        lines.extend(["## 知识体系", "", str(system.get("summary")), ""])
    table = system.get("table") or {}
    columns = table.get("columns") or []
    rows = table.get("rows") or []
    if columns and rows:
        lines.append("| " + " | ".join(str(c) for c in columns) + " |")
        lines.append("| " + " | ".join("---" for _ in columns) + " |")
        for row in rows:
            lines.append("| " + " | ".join(str(cell) for cell in row) + " |")
        lines.append("")
    glossary = spec.get("glossary") or []
    if glossary:
        lines.extend(["## 术语", ""])
        for item in glossary:
            lines.append(f"- **{item.get('term', '')}**：{item.get('meaning', '')}")
        lines.append("")
    lines.extend(["## 开篇讲解", ""])
    for segment in spec.get("study_segments") or []:
        lines.append(f"### {segment.get('title') or '分段'}")
        lines.append("")
        for point in segment.get("points") or []:
            if isinstance(point, str):
                lines.append(f"- {point}")
                continue
            lines.append(f"- {point.get('text') or ''}")
            if point.get("basic"):
                lines.append(f"  - 基础：{point.get('basic')}")
            for idx, example in enumerate(teaching_examples_of_point(point), 1):
                lines.append(f"  - 讲解例题 {idx}：{example.get('prompt') or ''}")
                if example.get("answer"):
                    lines.append(f"    - 答案：{example.get('answer')}")
                if example.get("explanation"):
                    lines.append(f"    - 解释：{example.get('explanation')}")
        lines.append("")
    lines.extend(["## 章节库", ""])
    for q in chapter_bank(spec):
        lines.append(f"- [{q.get('id')}] {q.get('stem')}")
    lines.extend(["", "## 终章库", ""])
    for q in final_bank(spec):
        lines.append(f"- [{q.get('id')}] {q.get('stem')}")
    portable = dict(spec)
    portable.pop("formula_border", None)
    lines.extend(["", f"<!-- COURSE_SPEC_JSON {json.dumps(portable, ensure_ascii=False)} -->", ""])
    atomic_write_text(path, "\n".join(lines))
    return path


def write_share_readme(paths: Dict[str, str]) -> Path:
    share = share_root_dir()
    lines = [
        "# 先看这里",
        "",
        "分享时请同时带上技能包和课程包。",
        "",
        f"- 技能包：`{paths.get('skill_zip', '')}`",
        f"- 课程日志（优先）：`{paths.get('course_md', '')}`",
        f"- 课程 zip（课程包较大时）：`{paths.get('course_zip', '')}`",
        "",
        "新用户打开这个 `share/` 文件夹就能找到课程包。接收后可以按自己的需要调整。",
        "",
    ]
    path = share / "先看这里.md"
    atomic_write_text(path, "\n".join(lines))
    return path


def export_share_bundle(course_dir: Optional[Path] = None) -> Dict[str, Any]:
    share = share_root_dir()
    skill_zip = export_skill_zip(share)
    result: Dict[str, Any] = {
        "ok": True,
        "share_dir": str(share),
        "skill_zip": str(skill_zip),
        "course_md": "",
        "course_zip": "",
    }
    if course_dir and course_dir.is_dir():
        course_md = export_course_log_markdown(course_dir, share)
        course_zip = export_clean_share_zip(course_dir, share)
        result["course_md"] = str(course_md)
        result["course_zip"] = str(course_zip)
        result["course_dir"] = str(course_dir)
    readme = write_share_readme(result)
    result["readme"] = str(readme)
    result["course_pack_dir"] = str(share)
    return result


def open_in_file_manager(path: Path) -> Dict[str, Any]:
    target = path.resolve()
    if target.is_file():
        target = target.parent
    target.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32":
        subprocess.Popen(["explorer", str(target)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"ok": True, "path": str(target), "tool": "explorer"}
    if sys.platform == "darwin":
        subprocess.Popen(["open", str(target)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"ok": True, "path": str(target), "tool": "finder"}
    for cmd in (
        ["xdg-open", str(target)],
        ["nautilus", str(target)],
        ["thunar", str(target)],
        ["pcmanfm", str(target)],
        ["dolphin", str(target)],
        ["nemo", str(target)],
        ["caja", str(target)],
    ):
        if shutil.which(cmd[0]):
            subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            return {"ok": True, "path": str(target), "tool": cmd[0]}
    return {"ok": False, "error": "没有找到可用的文件管理器", "path": str(target)}


def course_pack_location(active_slug: Optional[str] = None) -> Path:
    if active_slug:
        cdir = courses_root_dir() / safe_filename(active_slug)
        if cdir.is_dir():
            return cdir
    share = share_root_dir()
    if any(share.iterdir()):
        return share
    return courses_root_dir()


def load_spec_from_shared_path(src: Path) -> Dict[str, Any]:
    path = src.expanduser().resolve()
    if not path.exists():
        raise FileNotFoundError(f"找不到课程文件：{path}")
    if path.is_dir():
        spec = reconstruct_spec_from_markdown(path)
        if spec.get("topics"):
            return spec
        for name in ("课程包.md", "00_考纲总览.md"):
            candidate = path / name
            if candidate.is_file():
                return load_spec_from_shared_path(candidate)
        md_files = sorted(path.glob("*.md"))
        if md_files:
            return load_spec_from_shared_path(md_files[0])
        json_files = sorted(path.glob("*.json"))
        if json_files:
            return json.loads(json_files[0].read_text(encoding="utf-8"))
        raise ValueError("这个文件夹里没有可导入的课程日志")
    suffix = path.suffix.lower()
    if suffix == ".json":
        data = json.loads(path.read_text(encoding="utf-8"))
        return data.get("spec") if isinstance(data, dict) and "spec" in data and "topics" not in data else data
    if suffix in {".md", ".markdown", ".txt"}:
        text = path.read_text(encoding="utf-8")
        match = SPEC_BLOCK_RE.search(text)
        if match:
            return json.loads(match.group(1))
        raise ValueError("缺少 COURSE_SPEC_JSON 课程数据块。请使用「导出分享包」生成的课程日志，或把普通笔记发给 Agent 重新整理。")
    if suffix == ".zip":
        tmp = Path(tempfile.mkdtemp(prefix="course-pack-"))
        try:
            with zipfile.ZipFile(path) as zf:
                zf.extractall(tmp)
            children = [p for p in tmp.iterdir() if p.name not in {"__MACOSX"} and not p.name.startswith(".")]
            root = children[0] if len(children) == 1 and children[0].is_dir() else tmp
            return load_spec_from_shared_path(root)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    raise ValueError("冷启动可接收 zip、PDF、Markdown 或笔记。共享课程日志请用 Markdown 或 zip。")

