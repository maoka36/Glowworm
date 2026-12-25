#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Portable Markdown-first course storage, privacy isolator, and standalone HTML exporter.
All paths are strictly relative to the skill directory (courses/). Zero personal paths.
"""

from __future__ import annotations

import datetime as dt
from datetime import datetime, timedelta
import hashlib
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

import lang_rules
import study_engine as se
from launcher import env_port

FIXED_HOST = "127.0.0.1"
FIXED_PORT = env_port()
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
        "ai_assist_mode": "api",
        "llm_context_layers": {
            "topic_card": True,
            "weak_profile": True,
            "multi_turn": True,
        },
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
    "mcq": "choice",
    "fill": "fill",
    "open": "fill",
    "blank": "fill",
    "short": "short",
    "essay": "short",
    "case": "short",
    "code": "short",
    "occlusion": "occlusion",
    "occ": "occlusion",
    "diagram": "occlusion",
    "image_occlusion": "occlusion",
    "preposition": "preposition",
    "prep": "preposition",
    "pattern": "pattern",
    "sentence": "pattern",
    "sentence_pattern": "pattern",
    "cloze": "cloze",
    "gap": "cloze",
    "multi_fill": "cloze",
}

SAFE_HINTS = {
    "choice": "先读题干条件，再比较各选项的差别。不要先看哪个最眼熟。",
    "fill": "先看空格前后的词与条件，再判断空缺该怎么填。",
    "short": "先拆出核心结论与适用前提，再分点说明依据。",
    "occlusion": "先不点开遮罩，按空间位置或流程顺序在脑中完整复述一遍，再逐一揭晓核对。",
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


def _normalized(value: str) -> str:
    # NFKC 统一全半角与兼容字符
    text = unicodedata.normalize("NFKC", str(value or ""))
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


def _choice_letters(question: Dict[str, Any], value: str) -> str:
    """多选答案与顺序、分隔符无关：'C、A' 与 'AC' 等价。"""
    compact = re.sub(r"[\s,，、;；/]+", "", str(value or "")).lower()
    n = len(question.get("options") or [])
    if len(compact) > 1 and len(set(compact)) == len(compact) and all("a" <= ch < chr(97 + n) for ch in compact):
        return "".join(sorted(compact))
    return _choice_key(value, question.get("options") or [])


BLANK_RE = re.compile(r"_{2,}")
_NO_ENDING = {"-", "–", "—", "−", "/", "0", "ø", "Ø", "无", "不填"}


def judge_blanks(question: Dict[str, Any], response: str, tolerant: Optional[bool] = None) -> List[Dict[str, Any]]:
    """多空题逐空判分；作答用 | 连接。答案写 - 表示这里不加词尾，学生也要写 -，留空算没答。"""
    if tolerant is None:
        tolerant = bool(load_ui_prefs().get("tolerant_lang_match", True))
    given = str(response or "").split("|")
    out = []
    for i, blank in enumerate(question.get("blanks") or []):
        text = given[i].strip() if i < len(given) else ""
        refs = answer_variants(blank)
        if text and any(_normalized(text) == _normalized(ref) for ref in refs):
            ok, note = True, ""  # 也覆盖 + 这类纯符号答案
        elif text in _NO_ENDING or any(ref in _NO_ENDING for ref in refs):
            ok, note = text in _NO_ENDING and any(ref in _NO_ENDING for ref in refs), ""
            if not ok and text and text not in _NO_ENDING:
                ok, note = lang_rules.compare(text, [r for r in refs if r not in _NO_ENDING], str(question.get("lang") or ""), bool(tolerant))
        else:
            # 只填词尾时学生常写成 -en，前面的连字符不算错
            ok, note = lang_rules.compare(text.lstrip("-–"), [r.lstrip("-–") for r in refs], str(question.get("lang") or ""), bool(tolerant))
        out.append({"ok": ok, "given": text, "answer": refs[0] if refs else "", "why": str(blank.get("note") or ""), "note": note if ok else ""})
    return out


def _judge_cloze(question: Dict[str, Any], response: str, tolerant: Optional[bool]) -> Tuple[bool, str]:
    rows = judge_blanks(question, response, tolerant)
    bad = [(i, r) for i, r in enumerate(rows, 1) if not r["ok"]]
    if rows and not bad:
        return True, "；".join(r["note"] for r in rows if r["note"])
    parts = [f"第 {i} 空应为「{r['answer']}」" + (f"，你写的是「{r['given']}」" if r["given"] else "") + (f"：{r['why']}" if r["why"] else "") for i, r in bad]
    return False, f"{len(rows)} 个空对了 {len(rows) - len(bad)} 个。" + "；".join(p.rstrip("。") for p in parts) + "。"


def judge_answer(question: Dict[str, Any], response: str, tolerant: Optional[bool] = None) -> Tuple[bool, str]:
    """返回 (对不对, 一句提醒)；提醒可能为空。"""
    if question.get("blanks"):
        return _judge_cloze(question, response, tolerant)
    variants = answer_variants(question)
    if question.get("options"):
        given = _choice_letters(question, response)
        return bool(given) and any(given == _choice_letters(question, ref) for ref in variants), ""
    if tolerant is None:
        tolerant = bool(load_ui_prefs().get("tolerant_lang_match", True))
    return lang_rules.compare(response, variants, str(question.get("lang") or ""), bool(tolerant), bool(question.get("case_sensitive")))


def matches_answer(question: Dict[str, Any], response: str, tolerant: Optional[bool] = None) -> bool:
    return judge_answer(question, response, tolerant)[0]


def attach_course_context(spec: Dict[str, Any], question: Dict[str, Any]) -> Dict[str, Any]:
    """把课程级的语种和引用的短文写进题目，这样练习、回炉、导出拿到单题就能用。"""
    if spec.get("language"):
        question.setdefault("lang", spec["language"])
    ref = str(question.get("passage_id") or "")
    if ref:
        found = next((p for p in spec.get("passages") or [] if isinstance(p, dict) and str(p.get("id")) == ref), None)
        if found:
            question["passage"] = {"title": str(found.get("title") or ""), "text": str(found.get("text") or "")}
    return question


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


_LATEX_CTRL_REPAIRS = (
    (re.compile(r"\x0crac\b"), r"\\frac"),
    (re.compile(r"\x09o(?![a-zA-Z])"), r"\\to"),
    (re.compile(r"\x09an\b"), r"\\tan"),
    (re.compile(r"\x09imes\b"), r"\\times"),
    (re.compile(r"\x09heta\b"), r"\\theta"),
    (re.compile(r"\x09ext\b"), r"\\text"),
    (re.compile(r"\x09au\b"), r"\\tau"),
    (re.compile(r"\x08eta\b"), r"\\beta"),
    (re.compile(r"\x08inom\b"), r"\\binom"),
    (re.compile(r"\x08ar\b"), r"\\bar"),
    (re.compile(r"\x0dho\b"), r"\\rho"),
    (re.compile(r"\x0dight\b"), r"\\right"),
)


def repair_latex_escapes(obj: Any) -> Any:
    """Auto-heal common single-backslash LaTeX control chars from LLM JSON outputs."""
    if isinstance(obj, str):
        if any(ch in obj for ch in ("\x0c", "\x09", "\x08", "\x0d")):
            s = obj
            for pat, repl in _LATEX_CTRL_REPAIRS:
                s = pat.sub(repl, s)
            return s
        return obj
    if isinstance(obj, list):
        return [repair_latex_escapes(x) for x in obj]
    if isinstance(obj, dict):
        return {k: repair_latex_escapes(v) for k, v in obj.items()}
    return obj


def sanitize_svg_data_uri(uri: str) -> str:
    """Encode raw '#' in inline data:image/svg+xml;utf8 URIs so browsers never truncate hex colors."""
    s = str(uri or "").strip()
    if s.lower().startswith("data:image/svg+xml") and ";base64," not in s.lower():
        comma = s.find(",")
        if comma != -1:
            header = s[:comma + 1]
            body = s[comma + 1:].replace("#", "%23").replace("\r", "").replace("\n", " ")
            return header + body
    return s


_POS_DEPENDENT_OPT_RE = re.compile(
    r"(以上|上述|下列|两者|均正确|都不对|都正确|全对|全错|all\s+of\s+the\s+above|none\s+of\s+the\s+above|\b[a-d]\s*[和与及&/]\s*[a-d]\b)",
    re.IGNORECASE,
)


def _shuffle_choice_options(question: Dict[str, Any]) -> Dict[str, Any]:
    """Deterministically shuffle single-choice options to eliminate A/B position bias.

    - Uses a stable hash of (id + stem) so reloading never jitters option order.
    - Remaps 'A.'/'B.'/'C.'/'D.' prefixes and `answer` cleanly.
    - Skips multi-answer choices or position-dependent options ('以上都对', 'A和B', etc.).
    """
    if question.get("type") != "choice" or question.get("_options_shuffled"):
        return question
    opts = question.get("options")
    if not isinstance(opts, list) or len(opts) < 3 or len(opts) > 6:
        return question
    if se.refers_to_option_letters(question):
        return question
    raw_ans = str(question.get("answer") or "").strip().upper()
    # Only shuffle single-letter answers (A-F)
    m_ans = re.match(r"^([A-F])(?:[.、:：)）．]|$)", raw_ans)
    if not m_ans:
        return question
    ans_letter = m_ans.group(1)
    ans_idx = ord(ans_letter) - ord("A")
    if ans_idx < 0 or ans_idx >= len(opts):
        return question

    bodies: List[str] = []
    for idx, o in enumerate(opts):
        s = str(o or "").strip()
        if _POS_DEPENDENT_OPT_RE.search(s):
            return question
        m_pre = re.match(r"^([A-Fa-f])[.、:：)）．]\s*(.*)$", s, re.DOTALL)
        bodies.append(m_pre.group(2).strip() if m_pre else s)

    seed_src = f"{question.get('id', '')}::{question.get('stem', '')}".encode("utf-8", errors="ignore")
    digest = hashlib.sha256(seed_src).digest()
    indices = list(range(len(bodies)))
    # Deterministic Fisher-Yates using sha256 bytes
    for i in range(len(indices) - 1, 0, -1):
        j = digest[i % len(digest)] % (i + 1)
        indices[i], indices[j] = indices[j], indices[i]

    notes = question.get("option_notes") or {}
    new_notes: Dict[str, str] = {}
    new_opts: List[str] = []
    new_ans_letter = ans_letter
    for new_pos, old_idx in enumerate(indices):
        letter = chr(ord("A") + new_pos)
        new_opts.append(f"{letter}. {bodies[old_idx]}")
        old_letter = chr(ord("A") + old_idx)
        if notes.get(old_letter):
            new_notes[letter] = notes[old_letter]
        if old_idx == ans_idx:
            new_ans_letter = letter

    question["options"] = new_opts
    question["answer"] = new_ans_letter
    if notes:
        question["option_notes"] = new_notes
    question["_options_shuffled"] = True
    return question


def normalize_question(question: Dict[str, Any]) -> Dict[str, Any]:
    """返回规范化后的新题目；调用方必须使用返回值。"""
    question = repair_latex_escapes(question)
    question["type"] = normalize_question_type(question.get("type"))
    notes = question.get("option_notes")
    if isinstance(notes, list):
        notes = {chr(ord("A") + i): v for i, v in enumerate(notes)}
    if isinstance(notes, dict):
        question["option_notes"] = {str(k).strip().upper()[:1]: str(v).strip() for k, v in notes.items() if str(v or "").strip()}
    else:
        question.pop("option_notes", None)
    if isinstance(question.get("blanks"), list) and question["blanks"]:
        question["type"] = "cloze"
        question["blanks"] = [b if isinstance(b, dict) else {"answer": b} for b in question["blanks"]]
        question["answer"] = " | ".join(str(b.get("answer") or "-").strip() for b in question["blanks"])
    else:
        question.pop("blanks", None)
    level = se.parse_level(question.pop("level", None))
    if level:
        question["level"] = level
    if isinstance(question.get("rubric"), list):
        question["rubric"] = [str(x).strip() for x in question["rubric"] if str(x or "").strip()][:8]
    else:
        question.pop("rubric", None)
    question = _shuffle_choice_options(question)
    if question.get("image"):
        question["image"] = sanitize_svg_data_uri(str(question["image"]))
    if question.get("boxes") and isinstance(question.get("boxes"), list):
        question["type"] = "occlusion"
        cleaned_boxes = []
        for b in question["boxes"]:
            if not isinstance(b, dict):
                continue
            try:
                x = max(0.0, min(0.95, float(b.get("x", 0.1))))
                y = max(0.0, min(0.95, float(b.get("y", 0.1))))
                w = max(0.05, min(1.0 - x, float(b.get("w", 0.2))))
                h = max(0.04, min(1.0 - y, float(b.get("h", 0.1))))
            except (TypeError, ValueError):
                x, y, w, h = 0.1, 0.1, 0.2, 0.1
            cleaned_boxes.append({"x": round(x, 4), "y": round(y, 4), "w": round(w, 4), "h": round(h, 4), "label": str(b.get("label") or "").strip()})
        question["boxes"] = cleaned_boxes
    if isinstance(question.get("source"), dict):
        src = question["source"]
        question["source"] = {
            "from": str(src.get("from") or "自编").strip(),
            "file": str(src.get("file") or "").strip(),
            "page": src.get("page"),
            "quote": str(src.get("quote") or "").strip(),
            "checked": bool(src.get("checked", True)),
        }
    question["hint"] = safe_hint_for_question(question)
    return question


def pass_line_for_topic(topic: Dict[str, Any]) -> int:
    tier = topic.get("weight_tier") or weight_to_tier(int(topic.get("weight", 90)))
    target = int(load_learner_profile().get("target_score") or 75)
    if target <= 60:
        return 60
    if target >= 90:
        return 85 if tier == "high" else 70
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
    import html as _html
    title = spec.get("course_title") or course_dir.name
    safe_title = _html.escape(str(title), quote=True)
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
        "language": spec.get("language") or "",
        "exam_modes": spec.get("exam_modes") or [],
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
        q_lines.extend([f"## [{q.get('id', 'Q')}] {t_map.get(q.get('topic_id', ''), '')}", ""])
        if isinstance(q.get("passage"), dict):
            q_lines.extend([f"> {line}" for line in str(q["passage"].get("text") or "").splitlines()] + [""])
        q_lines.extend([q.get("stem", ""), ""])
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

    return spec, progress, runtime


def save_course_session(course_dir: Path, spec: Dict[str, Any], progress: Dict[str, Any], runtime: Dict[str, Any]) -> None:
    priv = course_dir / ".private_session"
    priv.mkdir(parents=True, exist_ok=True)
    runtime["updated_at"] = now_iso()
    atomic_write_json(priv / "course_meta.json", {"spec": spec, "progress": progress})
    atomic_write_json(priv / "runtime_state.json", runtime)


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


def learner_profile_path() -> Path:
    return skill_root_dir() / "learner_profile.json"


def default_learner_profile() -> Dict[str, Any]:
    return {
        "goal": "",
        "exam_date": "",              # YYYY-MM-DD（选填，用于计算考试倒计时与冲刺阶段）
        "study_mode": "exam_review",  # zero_base | exam_review
        "target_score": 75,           # 60 | 75 | 90
        "explain_depth": "standard",  # plain | standard | concise
        "out_of_scope": "",           # 本次不考 / 先不学边界，保护最近发展区
        "teaching_notes": "",         # 个人讲法偏好（对应 NOTES.md，跨会话持久生效）
        "mastered_floor": [],         # 已证实掌握 / 用户声明已会（抬高 ZPD 地板不重教）
        "weak_points": [],            # 每条支持 status: "active" | "resolved"（保留纠偏轨迹）
        "error_patterns": [],
        "notes": "",
        "last_active_at": "",
        "study_dates": [],            # ["YYYY-MM-DD", ...] 跨天学习打卡，用于算连续/累计复习天数
        "updated_at": now_iso(),
    }


def load_learner_profile() -> Dict[str, Any]:
    base = default_learner_profile()
    saved = read_json(learner_profile_path(), {})
    if isinstance(saved, dict):
        base.update(saved)
    if not isinstance(base.get("weak_points"), list):
        base["weak_points"] = []
    if not isinstance(base.get("error_patterns"), list):
        base["error_patterns"] = []
    if not isinstance(base.get("mastered_floor"), list):
        base["mastered_floor"] = []
    if not isinstance(base.get("study_dates"), list):
        base["study_dates"] = []
    # 兼容旧字段 notes -> teaching_notes
    if not base.get("teaching_notes") and base.get("notes"):
        base["teaching_notes"] = str(base.get("notes") or "").strip()
    return base


def _compute_streak_days(study_dates: List[str], today_str: str) -> int:
    valid = sorted({str(d)[:10] for d in study_dates if re.match(r"^\d{4}-\d{2}-\d{2}$", str(d)[:10])})
    if not valid:
        return 0
    try:
        today_dt = datetime.strptime(today_str, "%Y-%m-%d").date()
        last_dt = datetime.strptime(valid[-1], "%Y-%m-%d").date()
    except ValueError:
        return 0
    if (today_dt - last_dt).days > 1:
        return 0
    streak = 0
    cursor = last_dt
    date_set = set(valid)
    while cursor.strftime("%Y-%m-%d") in date_set:
        streak += 1
        cursor = cursor - timedelta(days=1)
    return streak


def build_time_state(profile: Optional[Dict[str, Any]] = None, due_count: int = 0) -> Dict[str, Any]:
    """Compute cross-session time awareness for Agent auto-reporting, UI banner, and LLM context."""
    prof = profile if isinstance(profile, dict) else load_learner_profile()
    now_dt = datetime.now()
    now_str = now_dt.strftime("%Y-%m-%d %H:%M:%S")
    today_str = now_dt.strftime("%Y-%m-%d")
    weekday_cn = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"][now_dt.weekday()]

    last_active = str(prof.get("last_active_at") or "").strip()
    hours_gap: Optional[float] = None
    gap_label = "首次开启复习"
    if last_active:
        try:
            last_dt = datetime.strptime(last_active[:19], "%Y-%m-%d %H:%M:%S")
            diff_sec = max(0.0, (now_dt - last_dt).total_seconds())
            hours_gap = round(diff_sec / 3600.0, 1)
            if diff_sec < 300:
                gap_label = "刚刚仍在复习"
            elif diff_sec < 3600:
                gap_label = f"距上次复习 {int(diff_sec // 60)} 分钟"
            elif diff_sec < 86400:
                gap_label = f"距上次复习 {int(diff_sec // 3600)} 小时"
            else:
                days = int(diff_sec // 86400)
                rem_h = int((diff_sec % 86400) // 3600)
                gap_label = f"距上次复习 {days} 天" + (f" {rem_h} 小时" if rem_h else "")
        except ValueError:
            pass

    exam_date = str(prof.get("exam_date") or "").strip()[:10]
    days_until_exam: Optional[int] = None
    exam_phase = ""
    if re.match(r"^\d{4}-\d{2}-\d{2}$", exam_date):
        try:
            ex_dt = datetime.strptime(exam_date, "%Y-%m-%d").date()
            days_until_exam = (ex_dt - now_dt.date()).days
            if days_until_exam < 0:
                exam_phase = "已过考期"
            elif days_until_exam == 0:
                exam_phase = "今日开考"
            elif days_until_exam == 1:
                exam_phase = "考前临门"
            elif days_until_exam <= 3:
                exam_phase = "最后冲刺"
            elif days_until_exam <= 10:
                exam_phase = "攻坚提分"
            else:
                exam_phase = "稳步夯实"
        except ValueError:
            exam_date = ""

    study_dates = list(prof.get("study_dates") or [])
    streak_days = _compute_streak_days(study_dates, today_str)
    studied_today = today_str in {str(d)[:10] for d in study_dates}

    # Deterministic ZPD + Time recommendation for Agent & UI
    if days_until_exam is not None and 0 <= days_until_exam <= 2:
        rec = f"已进入{exam_phase}阶段，优先清掉 {due_count} 道到期错题与高依据核心母题，跳过低频边缘点。" if due_count else f"已进入{exam_phase}阶段，直攻高依据核心母题与模拟教 AI 验收，保持手感。"
    elif due_count > 0 and (hours_gap is None or hours_gap >= 6):
        rec = f"{gap_label}，当前有 {due_count} 道错题到期回炉，建议先花 3 分钟闭卷回炉再推新专题。"
    elif due_count > 0:
        rec = f"当前有 {due_count} 道错题待回炉，可随时点击「回炉」巩固长期记忆。"
    elif hours_gap is not None and hours_gap >= 24:
        rec = f"{gap_label}，建议先回看上一节知识卡片唤醒记忆，再进入下一题。"
    else:
        rec = "节奏稳定，按当前最近发展区继续推进即可。"

    summary_parts = [f"{now_dt.strftime('%m月%d日')} {weekday_cn} {now_dt.strftime('%H:%M')}"]
    if days_until_exam is not None and days_until_exam >= 0:
        summary_parts.append(f"距考试 {days_until_exam} 天（{exam_phase}）" if days_until_exam > 0 else "今日开考")
    summary_parts.append(gap_label)
    if streak_days > 0:
        summary_parts.append(f"连续复习第 {streak_days} 天")
    if due_count > 0:
        summary_parts.append(f"{due_count} 题到期回炉")

    return {
        "now_local": now_str,
        "today": today_str,
        "weekday": weekday_cn,
        "last_active_at": last_active,
        "hours_since_last_study": hours_gap,
        "gap_label": gap_label,
        "exam_date": exam_date,
        "days_until_exam": days_until_exam,
        "exam_phase": exam_phase,
        "studied_today": studied_today,
        "study_streak_days": streak_days,
        "active_days_count": len({str(d)[:10] for d in study_dates if str(d).strip()}),
        "due_reviews_count": int(due_count),
        "recommended_action": rec,
        "summary_line": " · ".join(summary_parts),
    }


def build_daily_review_plan(
    spec: Dict[str, Any],
    progress: Dict[str, Any],
    profile: Optional[Dict[str, Any]] = None,
    due_reviews: Optional[Any] = None,
) -> Dict[str, Any]:
    """Deterministic time-driven daily review scheduler.

    Decides whether returning today/tomorrow requires a 3-minute yesterday warmup + spaced review
    before pushing the next ZPD topic, and returns the exact question IDs to launch immediately.
    """
    prof = profile if isinstance(profile, dict) else load_learner_profile()
    due_raw = due_reviews if due_reviews is not None else build_due_reviews(progress, spec)
    if isinstance(due_raw, dict):
        due_items = [x for x in (due_raw.get("items") or []) if isinstance(x, dict) and x.get("is_due", True)]
        due_cnt = int(due_raw.get("due_count", len(due_items)))
    elif isinstance(due_raw, list):
        due_items = [x for x in due_raw if isinstance(x, dict)]
        due_cnt = len(due_items)
    else:
        due_items = []
        due_cnt = 0
    ts = build_time_state(prof, due_count=due_cnt)

    today = ts["today"]
    last_day = (ts.get("last_active_at") or "")[:10]
    hours_gap = ts.get("hours_since_last_study")
    is_new_day = bool(last_day and last_day != today)
    is_long_gap = bool(hours_gap is not None and hours_gap >= 12.0)

    # Collect due spaced-review question IDs first (highest priority)
    due_qids: List[str] = []
    for item in due_items:
        qid = str(item.get("qid") or "").strip()
        if qid and qid not in due_qids:
            due_qids.append(qid)

    # If returning on a new day or >=12h later, pick up to 3 representative warmup questions
    # from recently practiced topics so yesterday's fluency turns into long-term storage strength!
    warmup_qids: List[str] = list(due_qids[:6])
    yesterday_topics: List[str] = []
    if (is_new_day or is_long_gap) and spec:
        q_by_id = {str(q.get("id")): q for q in (spec.get("questions") or []) if isinstance(q, dict) and q.get("id")}
        t_prog = progress.get("topics") or {}
        # Prefer topics practiced most recently (or with answered_qids)
        practiced_topics = []
        for t in (spec.get("topics") or []):
            tid = t.get("id")
            st = t_prog.get(tid) or {}
            ans_qids = [str(x) for x in (st.get("answered_qids") or []) if str(x) in q_by_id]
            if ans_qids:
                practiced_topics.append((str(st.get("last_practiced_at") or ""), t, ans_qids))
        practiced_topics.sort(key=lambda x: x[0], reverse=True)
        for _, t_obj, ans_qids in practiced_topics[:2]:
            yesterday_topics.append(str(t_obj.get("title") or t_obj.get("id")))
            # Pick 2 representative questions from the tail/middle (not already in due_qids)
            for qid in reversed(ans_qids):
                if qid not in warmup_qids:
                    warmup_qids.append(qid)
                if len(warmup_qids) >= max(3, len(due_qids) + 2):
                    break

    step = se.next_step(progress, spec.get("topics") or [], required_bank(spec))
    needs_review = bool(due_qids or ((is_new_day or is_long_gap) and warmup_qids))

    if due_qids and (is_new_day or is_long_gap):
        headline = f"跨天回归：先用 3 分钟过 {len(due_qids)} 道到期错题 + {max(0, len(warmup_qids) - len(due_qids))} 道昨日巩固题"
    elif due_qids:
        headline = f"有 {len(due_qids)} 道错题已到间隔回炉点，建议先回炉再推进"
    elif (is_new_day or is_long_gap) and warmup_qids:
        headline = f"新的一天开始：先抽 {len(warmup_qids)} 道昨日专题热身题唤醒记忆（抗遗忘）"
    elif step["kind"] == "teach":
        headline = f"本节题目已做完，把「{step['title']}」讲给 AI 听"
    elif step["kind"] == "practice":
        headline = f"无需额外回炉，直接推进当前专题：{step['title']}"
    else:
        headline = "全部专题已通关，可直接刷终章混合检验或导出复习讲义"

    return {
        "needs_review": needs_review,
        "is_new_day": is_new_day,
        "due_count": len(due_qids),
        "due_qids": due_qids,
        "warmup_qids": warmup_qids[:8],
        "warmup_count": len(warmup_qids[:8]),
        "yesterday_topics": yesterday_topics,
        "next_topic_id": step["topic_id"],
        "next_topic_title": step["title"],
        "today": se.today_tasks(
            progress, spec.get("topics") or [], required_bank(spec),
            len(warmup_qids[:8]) if needs_review else 0, prof.get("exam_date") or ""),
        "headline": headline,
        "suggested_cli": "scripts/cli.py warmup" if needs_review else "",
    }


def touch_study_activity() -> Dict[str, Any]:
    """Record current timestamp & date into learner profile so cross-session time_state stays accurate."""
    cur = load_learner_profile()
    now_str = now_iso()
    today_str = now_str[:10]
    dates = [str(d)[:10] for d in (cur.get("study_dates") or []) if str(d).strip()]
    if today_str not in dates:
        dates.append(today_str)
    cur["last_active_at"] = now_str
    cur["study_dates"] = sorted(set(dates))[-120:]
    cur["updated_at"] = now_str
    atomic_write_json(learner_profile_path(), cur)
    return cur


def record_mastered_floor(course_title: str, topic_title: str, evidence: str = "模拟教 AI 验收过关") -> Dict[str, Any]:
    """Evidence-backed Learning Record: record proven mastery to raise ZPD floor."""
    prof = load_learner_profile()
    floor = list(prof.get("mastered_floor") or [])
    c_clean = str(course_title or "").strip()[:60]
    t_clean = str(topic_title or "").strip()[:80]
    ev_clean = str(evidence or "已证实掌握").strip()[:120]
    if not t_clean:
        return prof
    existing = next((x for x in floor if isinstance(x, dict) and x.get("topic") == t_clean and x.get("course") == c_clean), None)
    if existing:
        existing["evidence"] = ev_clean
        existing["updated_at"] = now_iso()
    else:
        floor.insert(0, {
            "course": c_clean,
            "topic": t_clean,
            "evidence": ev_clean,
            "updated_at": now_iso(),
        })
    # Also mark matching active weak points as resolved (superseded, not erased!)
    wps = list(prof.get("weak_points") or [])
    for w in wps:
        if isinstance(w, dict) and w.get("topic") == t_clean and w.get("status", "active") != "resolved":
            w["status"] = "resolved"
            w["resolved_at"] = now_iso()
    return save_learner_profile({"mastered_floor": floor[:40], "weak_points": wps})


def save_learner_profile(updates: Dict[str, Any]) -> Dict[str, Any]:
    cur = load_learner_profile()
    if "goal" in updates:
        cur["goal"] = str(updates.get("goal") or "").strip()[:120]
    if "exam_date" in updates:
        ed = str(updates.get("exam_date") or "").strip()[:10]
        cur["exam_date"] = ed if re.match(r"^\d{4}-\d{2}-\d{2}$", ed) else ""
    if updates.get("study_mode") in ("zero_base", "exam_review"):
        cur["study_mode"] = updates["study_mode"]
    if "target_score" in updates:
        try:
            ts = int(updates["target_score"])
            cur["target_score"] = 60 if ts <= 65 else (90 if ts >= 85 else 75)
        except (TypeError, ValueError):
            pass
    if updates.get("explain_depth") in ("plain", "standard", "concise"):
        cur["explain_depth"] = updates["explain_depth"]
    if "out_of_scope" in updates:
        cur["out_of_scope"] = str(updates.get("out_of_scope") or "").strip()[:240]
    if "teaching_notes" in updates:
        tn = str(updates.get("teaching_notes") or "").strip()[:400]
        cur["teaching_notes"] = tn
        cur["notes"] = tn
    elif "notes" in updates:
        tn = str(updates.get("notes") or "").strip()[:400]
        cur["notes"] = tn
        cur["teaching_notes"] = tn
    if isinstance(updates.get("mastered_floor"), list):
        m_clean = []
        for item in updates["mastered_floor"][:40]:
            if isinstance(item, str) and item.strip():
                m_clean.append({"course": "", "topic": item.strip()[:80], "evidence": "用户声明已会", "updated_at": now_iso()})
            elif isinstance(item, dict) and str(item.get("topic") or "").strip():
                m_clean.append({
                    "course": str(item.get("course") or "").strip()[:60],
                    "topic": str(item.get("topic") or "").strip()[:80],
                    "evidence": str(item.get("evidence") or "已证实掌握").strip()[:120],
                    "updated_at": str(item.get("updated_at") or now_iso()),
                })
        cur["mastered_floor"] = m_clean
    if isinstance(updates.get("error_patterns"), list):
        cur["error_patterns"] = [str(x).strip()[:40] for x in updates["error_patterns"] if str(x).strip()][:12]
    if isinstance(updates.get("weak_points"), list):
        cleaned = []
        for idx, item in enumerate(updates["weak_points"][:80]):
            if not isinstance(item, dict):
                continue
            topic = str(item.get("topic") or "").strip()
            reason = str(item.get("reason") or "").strip()
            if not topic and not reason:
                continue
            cleaned.append({
                "id": str(item.get("id") or f"wp-{int(time.time()*1000)}-{idx}"),
                "course": str(item.get("course") or "").strip()[:60],
                "topic": topic[:80],
                "reason": reason[:200],
                "error_type": str(item.get("error_type") or "待巩固").strip()[:30],
                "status": "resolved" if item.get("status") == "resolved" else "active",
                "resolved_at": str(item.get("resolved_at") or "") if item.get("status") == "resolved" else "",
                "count": max(1, int(item.get("count") or 1)),
                "source": "manual" if item.get("source") == "manual" else "auto",
                "updated_at": str(item.get("updated_at") or now_iso()),
            })
        cur["weak_points"] = cleaned
    cur["updated_at"] = now_iso()
    atomic_write_json(learner_profile_path(), cur)
    return cur


def record_weak_point(course_title: str, topic_title: str, reason: str, error_type: str = "步骤/概念待巩固", source: str = "auto") -> Dict[str, Any]:
    prof = load_learner_profile()
    wps = list(prof.get("weak_points") or [])
    c_clean = str(course_title or "").strip()[:60]
    t_clean = str(topic_title or "").strip()[:80]
    r_clean = str(reason or "需结合解析再过一遍关键条件").strip()[:200]
    e_clean = str(error_type or "步骤/概念待巩固").strip()[:30]
    existing = next((w for w in wps if w.get("course") == c_clean and w.get("topic") == t_clean and w.get("source") != "manual"), None)
    if existing:
        existing["count"] = int(existing.get("count") or 1) + 1
        existing["reason"] = r_clean
        existing["error_type"] = e_clean
        existing["status"] = "active"
        existing["resolved_at"] = ""
        existing["updated_at"] = now_iso()
    else:
        wps.insert(0, {
            "id": f"wp-{int(time.time()*1000)}-{len(wps)}",
            "course": c_clean,
            "topic": t_clean,
            "reason": r_clean,
            "error_type": e_clean,
            "status": "active",
            "resolved_at": "",
            "count": 1,
            "source": source,
            "updated_at": now_iso(),
        })
    pats = list(prof.get("error_patterns") or [])
    if e_clean and e_clean not in pats:
        pats.insert(0, e_clean)
    return save_learner_profile({"weak_points": wps[:80], "error_patterns": pats[:12]})


def retract_weak_point(course_title: str, topic_title: str) -> None:
    """判定被更正为「对」时，收回刚才那一次自动记录的薄弱点。"""
    prof = load_learner_profile()
    wps = list(prof.get("weak_points") or [])
    for i, w in enumerate(wps):
        if w.get("course") == str(course_title)[:60] and w.get("topic") == str(topic_title)[:80] and w.get("source") != "manual":
            if int(w.get("count") or 1) > 1:
                w["count"] = int(w["count"]) - 1
            else:
                wps.pop(i)
            save_learner_profile({"weak_points": wps})
            return


def resolve_weak_point(course_title: str, topic_title: str) -> None:
    """该考点的错题全部出炉后，把自动记录的薄弱点标为已攻克。"""
    wps = list(load_learner_profile().get("weak_points") or [])
    hit = False
    for w in wps:
        if w.get("course") == str(course_title)[:60] and w.get("topic") == str(topic_title)[:80] \
                and w.get("source") != "manual" and w.get("status") != "resolved":
            w.update({"status": "resolved", "resolved_at": now_iso()})
            hit = True
    if hit:
        save_learner_profile({"weak_points": wps})


def build_due_reviews(progress: Dict[str, Any], spec: Dict[str, Any]) -> Dict[str, Any]:
    return se.build_due_reviews(progress, spec, load_learner_profile().get("exam_date") or "")


def due_question_ids(progress: Dict[str, Any], spec: Dict[str, Any]) -> set:
    return {x["qid"] for x in build_due_reviews(progress, spec)["items"] if x["is_due"]}


def build_public_ui_payload(active_slug: Optional[str] = None, previous_slug: Optional[str] = None) -> Dict[str, Any]:
    croot = courses_root_dir()
    courses = list_courses_summary(croot)
    prefs = load_ui_prefs()
    slug = active_slug if (active_slug and (croot / active_slug).is_dir()) else ""
    prev = previous_slug if (previous_slug and (croot / previous_slug).is_dir()) else (courses[0]["slug"] if courses else "")
    prev_title = next((c.get("course_title") or c["slug"] for c in courses if c["slug"] == prev), prev)

    if not slug:
        prof = load_learner_profile()
        return {
            "has_course": False,
            "courses": courses,
            "previous_course_slug": prev,
            "previous_course_title": prev_title if prev else "",
            "course_pack_dir": str(share_root_dir() if any(share_root_dir().iterdir()) else courses_root_dir()),
            "share_dir": str(share_root_dir()),
            "prefs": prefs,
            "profile": prof,
            "time_state": build_time_state(prof, due_count=0),
            "gacha_balance": GACHA_BALANCE,
            "server_time": now_iso(),
        }

    cdir = croot / slug
    spec, progress, runtime = ensure_course_session(cdir)
    topics = spec.get("topics", [])
    t_prog = progress.get("topics", {})

    prof = load_learner_profile()
    due_revs = build_due_reviews(progress, spec)
    due_ids = {x["qid"] for x in due_revs["items"] if x["is_due"]}
    bank = chapter_bank(spec)
    required = required_bank(spec)
    enriched = []
    for t in topics:
        tid = t["id"]
        st = t_prog.get(tid, {})
        t_qs = [q for q in required if q.get("topic_id") == tid]
        answered = set(st.get("answered_qids") or [])
        done = len(answered & {str(q.get("id")) for q in t_qs}) if answered else int(st.get("practiced_count", 0))
        req = len(t_qs) if t_qs else 1
        enriched.append({
            **t,
            "pass_line": pass_line_for_topic(t),
            "rarity": rarity_for_topic(t),
            "status": st.get("status", "pending"),
            "teach_ai_passed": bool(st.get("teach_ai_passed", False)),
            "teach_ai_score": st.get("teach_ai_score"),
            "weak_flag": bool(st.get("weak_flag", False)),
            "mastery": se.topic_mastery(progress, t, bank, due_ids, prof.get("exam_date") or ""),
            "placement": st.get("placement") or "",
            "topic_q_total": len(t_qs),
            "topic_q_done": min(len(t_qs), done) if t_qs else done,
            "chapter_practice_done": (done >= req) or bool(st.get("teach_ai_passed", False)) or st.get("placement") == "known",
            "last_error_spot": st.get("last_error_spot", ""),
            "user_summary": st.get("user_summary", ""),
        })

    for t in enriched:
        if t["placement"] == "known" and t["mastery"]["level"] in ("new", "learning"):
            t["mastery"]["label"] = "起点已会"
    placement = progress.get("placement") or {}
    all_passed = bool(enriched) and all(t["teach_ai_passed"] for t in enriched)
    due_n = int(due_revs["due_count"])
    t_state = build_time_state(prof, due_count=due_n)
    daily_plan = build_daily_review_plan(spec, progress, prof, due_revs)
    return {
        "has_course": True,
        "course_slug": slug,
        "course_pack_dir": str(cdir),
        "share_dir": str(share_root_dir()),
        "courses": courses,
        "course": {
            "course_title": spec.get("course_title") or slug,
            "subject_mode": spec.get("subject_mode", "mixed"),
            "language": spec.get("language") or "",
            "study_mode": spec.get("study_mode") or prof.get("study_mode", "exam_review"),
            "target_score": int(prof.get("target_score") or spec.get("target_score") or 75),
            "exam_modes": spec.get("exam_modes") or [],
            "material_notes": spec.get("material_notes") or "",
            "focus_audit": spec.get("focus_audit") or [],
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
            "due_reviews": due_revs,
            "placement": {
                "started": bool(placement), "done": bool(placement.get("done")), "plan": placement.get("plan") or [], "results": placement.get("results") or {},
                # 只在还没开始学的新课上推荐
                "offer": 0 if placement.get("done") or (progress.get("q_stats") and not placement) else sum(
                    len(r["qids"]) for r in placement.get("plan") or se.placement_plan(progress, topics, bank, prof.get("target_score"))),
            },
            "mixed_quiz_completed": bool(progress.get("mixed_quiz_completed", False)),
            "cards": progress.get("cards", []),
            "chapter_bank_count": len(bank),
            "required_count": len(required),
            "final_bank_count": len(final_bank(spec)),
            "teaching_example_count": teaching_example_count(spec),
            "draw_total": len(card_source_questions(spec)),
            "draw_count": int(progress.get("draw_count") or len(progress.get("collected_question_ids") or [])),
            "rarity_counts": rarity_counts(progress.get("cards") or [], collected_only=True),
            "achievement_unlocked": bool(progress.get("achievement_unlocked") or progress.get("mixed_quiz_completed")),
            "poster_path": progress.get("poster_path") or "",
        },
        "runtime": runtime,
        "streak": compute_streak_stats((t_prog.get(runtime.get("active_topic_id")) or {}).get("recent_results") or []),
        "prefs": prefs,
        "profile": prof,
        "time_state": t_state,
        "daily_review_plan": daily_plan,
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
    for field in ("course_title", "material_notes", "knowledge_system", "glossary", "study_segments", "focus_audit", "topics"):
        if field in spec and spec[field] is not None:
            spec[field] = repair_latex_escapes(spec[field])
    blocked_stems = teaching_stems(spec)

    def keep_bank(rows: List[Any], seen_ids: set, seen_stems: set) -> List[Dict[str, Any]]:
        kept: List[Dict[str, Any]] = []
        for question in rows or []:
            if not isinstance(question, dict) or is_teaching_question(question):
                continue
            question = repair_latex_escapes(question)
            if question.get("image"):
                question["image"] = sanitize_svg_data_uri(str(question["image"]))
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


def required_bank(spec: Dict[str, Any]) -> List[Dict[str, Any]]:
    """按目标分数算出来的必做章节题；改了目标分数立即生效。"""
    return se.required_questions(chapter_bank(spec), load_learner_profile().get("target_score"))


def optional_ids(spec: Dict[str, Any]) -> set:
    return {str(q.get("id")) for q in chapter_bank(spec)} - {str(q.get("id")) for q in required_bank(spec)}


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
    import html as _html
    title = spec.get("course_title") or course_dir.name
    safe_title = _html.escape(str(title), quote=True)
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
    import html as _html
    title = spec.get("course_title") or course_dir.name
    safe_title = _html.escape(str(title), quote=True)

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


def _inline_course_image_data_uri(course_dir: Path, img_ref: str) -> str:
    ref = str(img_ref or "").strip()
    if not ref:
        return ref
    if ref.startswith("data:"):
        return sanitize_svg_data_uri(ref)
    if ref.startswith(("http://", "https://")):
        return ref
    import base64
    cand = (course_dir / ref.lstrip("/")).resolve()
    try:
        if course_dir.resolve() not in cand.parents or not cand.is_file():
            return ref
        ext = cand.suffix.lower()
        mime = (
            "image/png" if ext == ".png"
            else "image/jpeg" if ext in (".jpg", ".jpeg")
            else "image/webp" if ext == ".webp"
            else "image/svg+xml" if ext == ".svg"
            else "image/gif" if ext == ".gif"
            else "application/octet-stream"
        )
        b64 = base64.b64encode(cand.read_bytes()).decode("ascii")
        return f"data:{mime};base64,{b64}"
    except Exception:
        return ref


def export_portable_quiz_html(course_dir: Path, dest_dir: Optional[Path] = None, theme: Optional[str] = None) -> Path:
    """Export a single self-contained mobile-friendly offline quiz + wrong-book HTML file."""
    spec, progress, _ = ensure_course_session(course_dir)
    chosen_theme = theme or load_ui_prefs().get("theme", "atlas")
    sdir = skill_root_dir()
    themes_css = (sdir / "ui" / "styles" / "themes.css").read_text(encoding="utf-8")
    math_js = (sdir / "ui" / "js" / "math-engine.js").read_text(encoding="utf-8")
    import html as _html
    title = spec.get("course_title") or course_dir.name
    safe_title = _html.escape(str(title), quote=True)
    topic_map = {t["id"]: t.get("title") or t["id"] for t in spec.get("topics") or []}

    all_qs: List[Dict[str, Any]] = []
    for bank_name, qs in (("章节题库", chapter_bank(spec)), ("终章综合", final_bank(spec))):
        for q in qs:
            item = dict(q)
            item["_bank"] = bank_name
            item["_topic_title"] = topic_map.get(item.get("topic_id", ""), item.get("topic_id", ""))
            if item.get("image"):
                item["image"] = _inline_course_image_data_uri(course_dir, str(item["image"]))
            all_qs.append(item)

    initial_wrong_ids = [str(r.get("qid")) for r in (progress.get("review_queue") or []) if r.get("qid")]
    pack_payload = {
        "title": title,
        "exported_at": now_iso(),
        "material_notes": spec.get("material_notes") or "",
        "knowledge_system": spec.get("knowledge_system") or {},
        "focus_audit": spec.get("focus_audit") or [],
        "topics": [{"id": t["id"], "title": t.get("title", ""), "key_formula": t.get("key_formula", ""), "pitfalls": t.get("pitfalls", "")} for t in (spec.get("topics") or [])],
        "questions": all_qs,
        "initial_wrong_ids": initial_wrong_ids,
    }
    safe_json = json.dumps(pack_payload, ensure_ascii=False).replace("</script>", "<\\/script>")
    storage_key = f"glowworm_portable_{safe_filename(course_dir.name)}"

    html = f"""<!DOCTYPE html>
<html lang="zh-CN" data-theme="{chosen_theme}">
<head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0"/>
<title>{safe_title} · 萤窗离线刷题本</title>
<style>
{themes_css}
*{{box-sizing:border-box}}
body{{margin:0;padding:16px 14px 72px;background:var(--bg-app);background-image:var(--bg-app-pattern);color:var(--text-main);font-family:var(--font-sans);line-height:1.65}}
.wrap{{max-width:720px;margin:0 auto}}
.top{{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px}}
.brand{{font-size:18px;font-weight:750}}.sub{{font-size:12px;color:var(--text-muted)}}
.tabs{{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}}
.tab,.btn{{appearance:none;border:1px solid var(--border-card);background:var(--bg-card);color:var(--text-main);border-radius:999px;padding:7px 14px;font-size:13px;font-weight:600;cursor:pointer}}
.tab.active,.btn.primary{{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}}
.card{{background:var(--bg-card);border:1px solid var(--border-card);border-radius:var(--radius-card);padding:18px;box-shadow:var(--shadow-card);margin-bottom:14px}}
.meta{{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:var(--text-muted);margin-bottom:8px;flex-wrap:wrap}}
.stem{{font-size:15.5px;font-weight:650;margin-bottom:12px}}
.opt{{display:block;width:100%;text-align:left;padding:11px 13px;margin-bottom:8px;border-radius:11px;border:1px solid var(--border-card);background:var(--bg-subtle);color:var(--text-main);font-size:14px;cursor:pointer}}
.opt.on{{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}}
.opt.ok{{background:var(--ok-bg);border-color:var(--ok-border);color:var(--ok-text);font-weight:650}}
.opt.err{{background:var(--err-bg);border-color:var(--err-border);color:var(--err-text);font-weight:650}}
.inp{{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border-card);background:var(--bg-subtle);color:var(--text-main);font-size:14px}}
.explain{{margin-top:12px;padding:12px;border-radius:12px;background:var(--bg-subtle);font-size:13.5px}}
.badge{{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:650}}
.b-verified{{background:var(--ok-bg);color:var(--ok-text)}}
.b-single_source{{background:rgba(217,119,6,.14);color:#b45309}}
.b-missed{{background:var(--err-bg);color:var(--err-text)}}
.occ-stage{{position:relative;display:inline-block;width:100%;border-radius:12px;overflow:hidden;border:1px solid var(--border-card);margin-bottom:10px;background:#fff}}
.occ-stage img{{display:block;width:100%;height:auto}}
.occ-box{{position:absolute;border:2px solid var(--accent);border-radius:8px;background:rgba(26,38,66,.88);color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;text-align:center;padding:3px 6px;cursor:pointer;transition:all .18s}}
.occ-box.revealed{{background:rgba(255,253,245,.94);color:#18181b;border-color:#16a34a}}
.tbl{{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px}}.tbl th,.tbl td{{border:1px solid var(--border-subtle);padding:7px 9px;text-align:left}}
.src-bar{{margin-top:8px;font-size:11.5px;color:var(--text-muted)}}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div><div class="brand">✦ {safe_title}</div><div class="sub">萤窗 Glowworm · 手机单文件离线刷题包（不联网即可作答与记录错题）</div></div>
    <button class="btn" id="backupBtn">进度备份/恢复</button>
  </header>
  <nav class="tabs">
    <button class="tab active" data-view="quiz">全部刷题 (<span id="cntAll">0</span>)</button>
    <button class="tab" data-view="wrong">错题本 (<span id="cntWrong">0</span>)</button>
    <button class="tab" data-view="overview">知识体系 & 重点核对</button>
  </nav>
  <main id="app"></main>
</div>
<script>{math_js}</script>
<script>
const PACK = {safe_json};
const SKEY = {json.dumps(storage_key)};
const fmt = s => window.ReviewMath ? window.ReviewMath.renderInlineText(String(s || '')) : String(s || '');
let state = {{ view: 'quiz', idx: 0, wrongIds: [...(PACK.initial_wrong_ids || [])], doneIds: [], answers: {{}} }};
try {{
  const saved = JSON.parse(localStorage.getItem(SKEY) || 'null');
  if (saved && typeof saved === 'object') state = Object.assign(state, saved);
}} catch (_) {{}}
const save = () => {{ try {{ localStorage.setItem(SKEY, JSON.stringify(state)); }} catch (_) {{}} }};
const norm = s => String(s || '').normalize('NFKC').replace(/[’‘ʼ´`]/g, "'").toLowerCase().replace(/\\s+/g, '').replace(/([^\\W_]|[^\\x00-\\x7f])[.。]+$/, '$1')
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const words = s => norm(String(s || '').normalize('NFKC').replace(/[’‘ʼ´`]/g, "'").split(/[^\\p{{L}}\\p{{N}}'-]+/u).filter(Boolean).join('|'));
const multiKeys = q => {{
  const a = String(q.answer || '').replace(/[\\s,，、;；/]+/g, '').toLowerCase();
  return (q.options || []).length && /^[a-h]{{2,}}$/.test(a) && new Set(a).size === a.length ? [...a].sort().join('') : '';
}};
let picked = new Set(), pickedFor = '';
const NO_END = ['-', '–', '—', '−', '/', '0', 'ø', '无', '不填'];
const blankOk = (q, b, v) => {{
  const refs = [b.answer, ...(b.accepted_answers || [])].filter(Boolean).map(String);
  const t = String(v || '').trim();
  if (!t) return false;
  if (NO_END.includes(t)) return refs.some(r => NO_END.includes(r));
  if (refs.some(r => norm(r) === norm(t))) return true;
  return refs.some(r => !NO_END.includes(r) && !!words(t) && words(t.replace(/^[-–]+/, '')) === words(r.replace(/^[-–]+/, '')));
}};
function matchAns(q, val) {{
  if ((q.blanks || []).length) return q.blanks.every((b, i) => blankOk(q, b, String(val).split('|')[i]));
  const opts = q.options || [];
  const multi = multiKeys(q);
  if (multi) return [...new Set(norm(val).replace(/[^a-z]/g, ''))].sort().join('') === multi;
  const cands = [q.answer, ...(q.accepted_answers || [])].filter(Boolean);
  if (opts.length) {{
    const g = norm(val).replace(/[^a-z0-9]/g, '');
    return cands.some(c => {{
      const k = norm(c).replace(/^([a-z])[.、:：)].*/, '$1').replace(/[^a-z0-9]/g, '');
      return g && (g === k || norm(val) === norm(c));
    }});
  }}
  // 外语按单词比：分写连写算错，句内标点不计
  if (q.lang && !['ja', 'ko'].includes(q.lang)) return cands.some(c => !!words(val) && words(val) === words(c));
  return cands.some(c => norm(val) === norm(c));
}}
function stemHtml(q, rec) {{
  if (!(q.blanks || []).length) return fmt(q.stem);
  let n = 0;
  const parts = String(q.stem).replace(/_{{2,}}/g, () => '\ue000');
  const vals = rec ? String(rec.val).split('|') : [];
  return `<span style="white-space:pre-line;line-height:2.1">` + fmt(parts).replace(/\ue000/g, () => {{
    const i = n++, b = q.blanks[i] || {{}};
    if (!rec) return `<input class="inp" data-blank="${{i}}" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="第 ${{i + 1}} 空" style="display:inline-block;width:5em;padding:2px 6px;margin:0 2px">`;
    const ok = blankOk(q, b, vals[i]), esc = document.createElement('i');
    esc.textContent = vals[i] || '空';
    return ok ? `<b style="color:var(--ok-text)">${{esc.innerHTML}}</b>` : `<s style="color:var(--err-text)">${{esc.innerHTML}}</s> <b style="color:var(--ok-text)">${{fmt(b.answer)}}</b>`;
  }}) + '</span>';
}}
function listForView() {{
  if (state.view === 'wrong') return PACK.questions.filter(q => state.wrongIds.includes(q.id));
  return PACK.questions;
}}
function markResult(q, ok, userVal) {{
  state.answers[q.id] = {{ ok, val: userVal }};
  if (!state.doneIds.includes(q.id)) state.doneIds.push(q.id);
  if (!ok && !state.wrongIds.includes(q.id)) state.wrongIds.push(q.id);
  if (ok) state.wrongIds = state.wrongIds.filter(id => id !== q.id);
  save();
  render();
}}
function renderOverview() {{
  const ks = PACK.knowledge_system || {{}};
  const tbl = ks.table || {{}};
  const audit = PACK.focus_audit || [];
  const labelMap = {{ verified: '有据', single_source: '孤证', missed: '漏划' }};
  return `
    <section class="card">
      <h3 style="margin:0 0 8px">知识体系骨架</h3>
      <p style="margin:0 0 10px">${{fmt(ks.summary || '按章节循序渐进刷题，错题自动归档至错题本。')}}</p>
      ${{(tbl.rows && tbl.rows.length) ? `<table class="tbl"><thead><tr>${{(tbl.columns||[]).map(c=>`<th>${{fmt(c)}}</th>`).join('')}}</tr></thead><tbody>${{tbl.rows.map(r=>`<tr>${{r.map(c=>`<td>${{fmt(c)}}</td>`).join('')}}</tr>`).join('')}}</tbody></table>` : ''}}
    </section>
    ${{audit.length ? `<section class="card"><h3 style="margin:0 0 10px">重点交叉核对（有据 / 孤证 / 漏划）</h3>${{audit.map(a=>`<div style="padding:8px 0;border-bottom:1px solid var(--border-subtle)"><span class="badge b-${{a.status||'verified'}}">${{labelMap[a.status]||a.status}}</span> <strong>${{fmt(a.point)}}</strong><div class="sub" style="margin-top:4px">${{fmt(a.evidence||'')}} ${{a.note ? '· ' + fmt(a.note) : ''}}</div></div>`).join('')}}</section>` : ''}}
    <section class="card">
      <h3 style="margin:0 0 8px">章节核心公式与避坑速览</h3>
      ${{(PACK.topics||[]).map(t=>`<div style="padding:8px 0;border-bottom:1px solid var(--border-subtle)"><strong>${{fmt(t.title)}}</strong>${{t.key_formula ? `<div style="margin:4px 0">${{fmt('$'+t.key_formula+'$')}}</div>` : ''}}${{t.pitfalls ? `<div class="sub">易错：${{fmt(t.pitfalls)}}</div>` : ''}}</div>`).join('')}}
    </section>`;
}}
function render() {{
  document.getElementById('cntAll').textContent = PACK.questions.length;
  document.getElementById('cntWrong').textContent = state.wrongIds.length;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === state.view));
  const root = document.getElementById('app');
  if (state.view === 'overview') {{ root.innerHTML = renderOverview(); return; }}
  const qs = listForView();
  if (!qs.length) {{
    root.innerHTML = `<section class="card" style="text-align:center;padding:36px 18px"><strong>${{state.view === 'wrong' ? '错题本已清空！继续保持！' : '当前暂无题目'}}</strong></section>`;
    return;
  }}
  if (state.idx >= qs.length) state.idx = 0;
  const q = qs[state.idx];
  const rec = state.answers[q.id];
  const isOcc = q.type === 'occlusion' && q.image && (q.boxes || []).length;
  let bodyHtml = '';
  if (isOcc) {{
    bodyHtml = `<div class="occ-stage"><img src="${{q.image}}" alt="${{q.image_alt||'识图题'}}"/>${{(q.boxes||[]).map((b,i)=>`<button type="button" class="occ-box" data-occ="${{i}}" style="left:${{b.x*100}}%;top:${{b.y*100}}%;width:${{b.w*100}}%;height:${{b.h*100}}%">${{i+1}}</button>`).join('')}}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <button class="btn" id="occShowAll">显示全部标注</button>
      <button class="btn primary" id="occPass">全部记住 ✓</button>
      <button class="btn" id="occFail">有模糊处 · 进错题本</button>
    </div>`;
  }} else if ((q.options || []).length) {{
    bodyHtml = q.options.map((o, i) => {{
      const k = (o.match(/^([A-Za-z])[.、:：)]/) || [null, String.fromCharCode(65+i)])[1];
      let cls = 'opt';
      if (rec) {{
        const multi = multiKeys(q);
        if (multi ? multi.includes(k.toLowerCase()) : matchAns(q, k)) cls += ' ok';
        else if (multi ? String(rec.val).includes(k) : rec.val === k) cls += ' err';
      }} else if (pickedFor === q.id && picked.has(k)) cls += ' on';
      return `<button class="${{cls}}" data-opt="${{k}}">${{fmt(o)}}</button>`;
    }}).join('') + (multiKeys(q) && !rec ? '<button class="btn primary" id="submitMulti">多选 · 选好后提交</button>' : '');
  }} else if ((q.blanks || []).length) {{
    bodyHtml = rec ? '' : `${{/词尾|不用加/.test(q.stem) ? '<div class="sub" style="margin:0 0 8px">不用加词尾的空写 -</div>' : ''}}<button class="btn primary" id="submitCloze">核对答案</button>`;
  }} else if (rec && rec.pending) {{
    bodyHtml = `<div class="explain"><div>我的作答：${{fmt(rec.val)}}</div></div>
      <div class="explain"><strong>参考答案</strong><div>${{fmt(q.answer)}}</div>${{(q.rubric||[]).length ? `<ul>${{q.rubric.map(r=>`<li>${{fmt(r)}}</li>`).join('')}}</ul>` : ''}}</div>
      <div class="sub" style="margin:8px 0">逐条对照后，按闭卷时的真实水平判定：</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-self="1">会了</button><button class="btn" data-self="0">模糊</button><button class="btn" data-self="0">不会</button></div>`;
  }} else {{
    bodyHtml = `<textarea class="inp" id="ansInp" rows="3" placeholder="输入你的作答...">${{rec ? rec.val : ''}}</textarea>
      <div style="margin-top:8px;display:flex;gap:8px"><button class="btn primary" id="submitFill">核对答案</button></div>`;
  }}
  const src = q.source || {{}};
  const srcText = src.from ? `出处：${{src.from}}${{src.file ? ' · ' + src.file : ''}}${{src.page ? ' P.' + src.page : ''}}${{src.checked === false ? '（未核原页）' : ''}}` : '';
  root.innerHTML = `<section class="card">
    <div class="meta"><span>${{q._bank}} · ${{fmt(q._topic_title)}}</span><span>${{state.idx + 1}} / ${{qs.length}}</span></div>
    ${{q.passage ? `<details open class="explain"><summary>${{fmt(q.passage.title || '短文')}}</summary><div style="white-space:pre-line">${{fmt(q.passage.text)}}</div></details>` : ''}}
    <div class="stem">${{stemHtml(q, rec)}}</div>
    ${{(!isOcc && q.image) ? `<img src="${{q.image}}" style="width:100%;border-radius:10px;margin-bottom:10px;border:1px solid var(--border-card)"/>` : ''}}
    ${{bodyHtml}}
    <details style="margin-top:8px"><summary style="cursor:pointer;font-size:13px;color:var(--text-muted)">看一眼思路提示</summary><div style="margin-top:6px;font-size:13px">${{fmt(q.hint)}}</div></details>
    ${{(rec && !rec.pending) ? `<div class="explain"><div style="font-weight:700;margin-bottom:6px;color:${{rec.ok ? 'var(--ok-text)' : 'var(--err-text)'}}">${{rec.ok ? '✓ 回答正确' : '✗ 已记录到错题本'}} · 标准答案：${{fmt(q.answer)}}</div>${{(q.blanks||[]).map((b,i)=>b.note && !blankOk(q,b,String(rec.val).split('|')[i]) ? `<div>第 ${{i+1}} 空：${{fmt(b.note)}}</div>` : '').join('')}}<div>${{fmt(q.explanation || '')}}</div>${{(q.steps||[]).map((s,i)=>`<div style="margin-top:4px"><strong>Step ${{i+1}}.</strong> ${{fmt(s)}}</div>`).join('')}}</div>` : ''}}
    ${{srcText ? `<div class="src-bar">${{srcText}}</div>` : ''}}
    <div style="display:flex;justify-content:space-between;margin-top:14px">
      <button class="btn" id="prevBtn">← 上一题</button>
      <button class="btn primary" id="nextBtn">下一题 →</button>
    </div>
  </section>`;

  root.querySelectorAll('[data-opt]').forEach(b => b.onclick = () => {{
    const k = b.dataset.opt;
    if (!multiKeys(q)) return markResult(q, matchAns(q, k), k);
    if (rec) return;
    if (pickedFor !== q.id) {{ picked = new Set(); pickedFor = q.id; }}
    if (picked.has(k)) picked.delete(k); else picked.add(k);
    render();
  }});
  const sm = document.getElementById('submitMulti');
  if (sm) sm.onclick = () => {{ const v = pickedFor === q.id ? [...picked].sort().join('') : ''; if (v) markResult(q, matchAns(q, v), v); }};
  const sc = document.getElementById('submitCloze');
  if (sc) sc.onclick = () => {{
    const v = [...root.querySelectorAll('[data-blank]')].map(x => x.value.replace(/\\|/g, '').trim());
    if (v.some(x => !x)) {{ alert('还有空没填'); return; }}
    markResult(q, matchAns(q, v.join('|')), v.join('|'));
  }};
  const sf = document.getElementById('submitFill');
  if (sf) sf.onclick = () => {{ const v = document.getElementById('ansInp').value.trim(); if (!v) return; const ok = matchAns(q, v); if (!ok && q.type === 'short') {{ state.answers[q.id] = {{ pending: true, val: v }}; save(); render(); }} else markResult(q, ok, v); }};
  root.querySelectorAll('[data-self]').forEach(b => b.onclick = () => markResult(q, b.dataset.self === '1', rec.val));
  root.querySelectorAll('[data-occ]').forEach(b => b.onclick = () => {{
    const bi = Number(b.dataset.occ);
    const rev = b.classList.toggle('revealed');
    b.textContent = rev ? ((q.boxes[bi]||{{}}).label || (bi+1)) : String(bi+1);
  }});
  const osa = document.getElementById('occShowAll');
  if (osa) osa.onclick = () => root.querySelectorAll('[data-occ]').forEach(b => {{ const bi = Number(b.dataset.occ); b.classList.add('revealed'); b.textContent = (q.boxes[bi]||{{}}).label || (bi+1); }});
  const op = document.getElementById('occPass'); if (op) op.onclick = () => markResult(q, true, '遮图全部记住');
  const of = document.getElementById('occFail'); if (of) of.onclick = () => markResult(q, false, '遮图存在模糊处');
  document.getElementById('prevBtn').onclick = () => {{ state.idx = (state.idx - 1 + qs.length) % qs.length; save(); render(); }};
  document.getElementById('nextBtn').onclick = () => {{ state.idx = (state.idx + 1) % qs.length; save(); render(); }};
}}
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {{ state.view = t.dataset.view; state.idx = 0; save(); render(); }});
document.getElementById('backupBtn').onclick = () => {{
  const code = JSON.stringify({{ wrongIds: state.wrongIds, doneIds: state.doneIds }});
  const res = prompt('以下是你的离线进度码（可复制存入备忘录）；粘贴旧进度码点确定即可恢复：', code);
  if (res && res !== code) {{
    try {{
      const parsed = JSON.parse(res);
      if (Array.isArray(parsed.wrongIds)) state.wrongIds = parsed.wrongIds;
      if (Array.isArray(parsed.doneIds)) state.doneIds = parsed.doneIds;
      save(); render(); alert('进度已恢复！');
    }} catch (_) {{ alert('进度码格式不正确'); }}
  }}
}};
render();
</script>
</body></html>"""
    out_dir = dest_dir or share_root_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{safe_filename(title)}_手机离线刷题包.html"
    atomic_write_text(out, html)
    return out


def export_printable_handout_html(course_dir: Path, layout: str = "compact", dest_dir: Optional[Path] = None) -> Path:
    """Zero-dependency printable handout HTML with @media print (compact vs spacious iPad/paper handwriting)."""
    import html as _html

    spec, progress, _ = ensure_course_session(course_dir)
    mode = "spacious" if str(layout).strip().lower() == "spacious" else "compact"
    sdir = skill_root_dir()
    math_js = (sdir / "ui" / "js" / "math-engine.js").read_text(encoding="utf-8")
    title = spec.get("course_title") or course_dir.name
    safe_title = _html.escape(str(title), quote=True)
    profile = load_learner_profile()
    study_mode_label = "零基础精讲" if (spec.get("study_mode") or profile.get("study_mode")) == "zero_base" else "考前速刷复习"
    target_score = int(profile.get("target_score") or spec.get("target_score") or 75)
    score_label = "60分及格保底" if target_score <= 60 else ("90+ 冲刺高分" if target_score >= 90 else "75~80分稳过良好")
    layout_label = "留白手写版（iPad / 打印刷题）" if mode == "spacious" else "紧凑省纸版（考前速览）"

    topic_map = {t["id"]: t for t in (spec.get("topics") or [])}
    all_qs: List[Dict[str, Any]] = []
    for bank_name, qs in (("章节练习", chapter_bank(spec)), ("终章综合", final_bank(spec))):
        for q in qs:
            item = dict(q)
            item["_bank"] = bank_name
            item["_topic_title"] = (topic_map.get(item.get("topic_id", "")) or {}).get("title") or item.get("topic_id", "")
            if item.get("image"):
                item["image"] = _inline_course_image_data_uri(course_dir, str(item["image"]))
            all_qs.append(item)

    payload = {
        "title": title,
        "layout": mode,
        "study_mode_label": study_mode_label,
        "score_label": score_label,
        "exported_at": now_iso(),
        "material_notes": spec.get("material_notes") or "",
        "knowledge_system": spec.get("knowledge_system") or {},
        "focus_audit": spec.get("focus_audit") or [],
        "topics": spec.get("topics") or [],
        "questions": all_qs,
    }
    safe_json = json.dumps(payload, ensure_ascii=False).replace("</script>", "<\\/script>")
    alt_layout = "compact" if mode == "spacious" else "spacious"
    alt_label = "切换到紧凑省纸版" if mode == "spacious" else "切换到留白手写版（iPad）"

    html = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/>
<title>{safe_title} · {layout_label}</title>
<style>
*{{box-sizing:border-box}}
body{{margin:0;padding:0;background:#f4f1ea;color:#1b2234;font-family:"PingFang SC","Microsoft YaHei",-apple-system,sans-serif;-webkit-font-smoothing:antialiased}}
.toolbar{{position:sticky;top:0;z-index:20;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 20px;background:#162038;color:#fbf7ee;box-shadow:0 4px 16px rgba(0,0,0,.15)}}
.toolbar-btns{{display:flex;gap:8px;flex-wrap:wrap}}
.tbtn{{appearance:none;border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.12);color:#fff;padding:7px 14px;border-radius:999px;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none}}
.tbtn.primary{{background:#f3cf82;color:#141c30;border-color:#f3cf82}}
.sheet{{max-width:860px;margin:20px auto 48px;background:#fff;padding:{"36px 42px" if mode=="spacious" else "24px 28px"};border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.06)}}
.doc-head{{border-bottom:2px solid #1b2a4a;padding-bottom:12px;margin-bottom:16px}}
.doc-title{{margin:0;font-size:{"24px" if mode=="spacious" else "20px"};color:#141c30}}
.doc-meta{{margin-top:6px;font-size:12.5px;color:#566583;display:flex;gap:12px;flex-wrap:wrap}}
h2{{font-size:{"17px" if mode=="spacious" else "15px"};margin:18px 0 8px;padding-left:10px;border-left:4px solid #234373;color:#141c30}}
.tbl{{width:100%;border-collapse:collapse;font-size:{"13.5px" if mode=="spacious" else "12px"};margin:8px 0 12px}}
.tbl th,.tbl td{{border:1px solid #d7dde8;padding:{"8px 10px" if mode=="spacious" else "5px 8px"};text-align:left;vertical-align:top}}
.tbl th{{background:#f0f4fa;color:#192b4b}}
.audit-row{{padding:6px 10px;border-radius:8px;background:#f8f9fc;border:1px solid #e3e8f2;margin-bottom:6px;font-size:12.5px}}
.tag{{display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;margin-right:6px}}
.t-verified{{background:#e6f6ec;color:#15803d}}.t-single_source{{background:#fef3c7;color:#b45309}}.t-missed{{background:#ffe4e6;color:#be123c}}
.topic-box{{border:1px solid #dde3ee;border-radius:10px;padding:{"14px 16px" if mode=="spacious" else "9px 12px"};margin-bottom:10px;break-inside:avoid}}
.ac-list{{margin:6px 0 0;padding-left:18px;font-size:12.5px;color:#2c3c5b}}
.q-item{{border:1px solid #e2e7f0;border-radius:10px;padding:{"14px 16px" if mode=="spacious" else "9px 12px"};margin-bottom:{"16px" if mode=="spacious" else "9px"};break-inside:avoid}}
.q-head{{font-size:11.5px;color:#64748b;display:flex;justify-content:space-between;margin-bottom:5px}}
.q-stem{{font-size:{"15px" if mode=="spacious" else "13.2px"};font-weight:650;line-height:1.6}}
.q-opts{{margin:8px 0 4px;display:grid;grid-template-columns:{"1fr" if mode=="spacious" else "1fr 1fr"};gap:4px 14px;font-size:{"14px" if mode=="spacious" else "12.5px"}}}
.q-img{{max-width:100%;max-height:240px;margin:8px 0;border:1px solid #dde3ee;border-radius:8px;display:block}}
.scratch-pad{{margin-top:10px;min-height:112px;border:1px dashed #b8c4d9;border-radius:8px;background:repeating-linear-gradient(180deg,#ffffff 0px,#ffffff 26px,#eef2f9 27px);padding:6px 10px;font-size:11px;color:#94a3b8}}
.ans-inline{{margin-top:7px;padding:7px 10px;border-radius:8px;background:#f6f8fc;font-size:12.2px;line-height:1.55}}
.ans-appendix{{page-break-before:always;margin-top:24px;padding-top:14px;border-top:2px solid #1b2a4a}}
@page{{size:A4;margin:{"16mm" if mode=="spacious" else "11mm"}}}
@media print{{
  body{{background:#fff}}
  .toolbar{{display:none !important}}
  .sheet{{margin:0;padding:0;box-shadow:none;max-width:none;border-radius:0}}
}}
</style>
</head>
<body>
<div class="toolbar">
  <div><strong>萤窗 Glowworm · {layout_label}</strong><span style="opacity:.75;font-size:12px;margin-left:8px">点击右侧按钮即可直接打印或另存为 PDF</span></div>
  <div class="toolbar-btns">
    <a class="tbtn" href="/api/print-handout?layout={alt_layout}">{alt_label}</a>
    <button class="tbtn primary" onclick="window.print()">打印 / 另存为 PDF</button>
  </div>
</div>
<article class="sheet" id="doc"></article>
<script>{math_js}</script>
<script>
const D = {safe_json};
const fmt = s => window.ReviewMath ? window.ReviewMath.renderInlineText(String(s || '')) : String(s || '');
const auditLbl = {{ verified: '有据', single_source: '孤证', missed: '漏划' }};
const isSpacious = D.layout === 'spacious';
const ks = D.knowledge_system || {{}};
const tbl = ks.table || {{}};
let html = `
  <header class="doc-head">
    <h1 class="doc-title">${{fmt(D.title)}}</h1>
    <div class="doc-meta">
      <span>模式：${{D.study_mode_label}}</span>
      <span>目标档位：${{D.score_label}}</span>
      <span>版式：${{isSpacious ? '留白手写版（答案附文末）' : '紧凑省纸速览版'}}</span>
      <span>题量：${{(D.questions||[]).length}} 题</span>
    </div>
  </header>
  <h2>一、知识体系骨架与重点核对</h2>
  <p style="font-size:13.5px;line-height:1.65;margin:6px 0">${{fmt(ks.summary || '')}}</p>
  ${{(tbl.rows && tbl.rows.length) ? `<table class="tbl"><thead><tr>${{(tbl.columns||[]).map(c=>`<th>${{fmt(c)}}</th>`).join('')}}</tr></thead><tbody>${{tbl.rows.map(r=>`<tr>${{r.map(c=>`<td>${{fmt(c)}}</td>`).join('')}}</tr>`).join('')}}</tbody></table>` : ''}}
  ${{(D.focus_audit||[]).map(a=>`<div class="audit-row"><span class="tag t-${{a.status||'verified'}}">${{auditLbl[a.status]||a.status}}</span><strong>${{fmt(a.point)}}</strong> — ${{fmt(a.evidence||'')}} ${{a.note ? '（'+fmt(a.note)+'）' : ''}}</div>`).join('')}}
  <h2>二、章节核心要点与硬性验收标准</h2>
  ${{(D.topics||[]).map((t,i)=>`<div class="topic-box">
    <div style="font-weight:700;font-size:14px">${{i+1}}. ${{fmt(t.title)}}</div>
    ${{t.key_formula ? `<div style="margin:5px 0;padding:5px 9px;background:#f8fafc;border-radius:6px;font-size:12.5px">核心式/规则：${{fmt(t.key_formula)}}</div>` : ''}}
    ${{t.pitfalls ? `<div style="font-size:12.5px;color:#b91c1c;margin-top:4px">避坑：${{fmt(t.pitfalls)}}</div>` : ''}}
    ${{(t.acceptance_criteria||[]).length ? `<ul class="ac-list">${{t.acceptance_criteria.map(c=>`<li>☐ 验收标准：${{fmt(c)}}</li>`).join('')}}</ul>` : ''}}
  </div>`).join('')}}
  <h2>三、实战习题册（${{isSpacious ? '闭卷作答区 · 答案见文末附录' : '题解对照速览'}}）</h2>
  ${{(D.questions||[]).map((q,i)=>`<div class="q-item">
    <div class="q-head"><span>第 ${{i+1}} 题 · ${{q._bank}} · ${{fmt(q._topic_title)}}</span><span>${{q.source && q.source.from ? q.source.from + (q.source.file ? ' · ' + q.source.file : '') : ''}}</span></div>
    <div class="q-stem">${{fmt(q.stem)}}</div>
    ${{q.image ? `<img class="q-img" src="${{q.image}}" alt="配图"/>` : ''}}
    ${{(q.options||[]).length ? `<div class="q-opts">${{q.options.map(o=>`<div>${{fmt(o)}}</div>`).join('')}}</div>` : ''}}
    ${{isSpacious ? `<div class="scratch-pad">手写推导 / 作答区</div>` : `<div class="ans-inline"><strong>答案：</strong>${{fmt(q.answer)}}　<strong>解析：</strong>${{fmt(q.explanation || (q.steps||[]).join('；'))}}</div>`}}
  </div>`).join('')}}
`;
if (isSpacious) {{
  html += `<section class="ans-appendix"><h2>附录 · 全部题目标准答案与分步解析</h2>${{(D.questions||[]).map((q,i)=>`<div style="padding:7px 0;border-bottom:1px solid #e5e9f2;font-size:12.8px"><strong>第 ${{i+1}} 题</strong>（答案：${{fmt(q.answer)}}）：${{fmt(q.explanation || '')}} ${{(q.steps||[]).length ? '<br/>' + q.steps.map((s,k)=>`Step ${{k+1}}. ${{fmt(s)}}`).join(' ｜ ') : ''}}</div>`).join('')}}</section>`;
}}
document.getElementById('doc').innerHTML = html;
</script>
</body></html>"""
    out_dir = dest_dir or share_root_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    suffix = "留白手写版讲义" if mode == "spacious" else "紧凑省纸版讲义"
    out = out_dir / f"{safe_filename(title)}_{suffix}.html"
    atomic_write_text(out, html)
    return out


def export_mindmap_svg(course_dir: Path, dest_dir: Optional[Path] = None) -> Path:
    """Zero-dependency vector SVG review mindmap showing hierarchy, acceptance criteria, and error badges."""
    import xml.sax.saxutils as _xml

    spec, progress, _ = ensure_course_session(course_dir)
    title = str(spec.get("course_title") or course_dir.name)
    topics = spec.get("topics") or []
    rq_items = progress.get("review_queue") or []
    wrong_by_tid: Dict[str, int] = {}
    for item in rq_items:
        tid = str(item.get("topic_id") or "")
        if tid:
            wrong_by_tid[tid] = wrong_by_tid.get(tid, 0) + 1

    def esc(s: str, limit: int = 38) -> str:
        clean = re.sub(r"\s+", " ", str(s or "").replace("[[", "").replace("]]", "").replace("==", "").replace("!!", "")).strip()
        if len(clean) > limit:
            clean = clean[: limit - 1] + "…"
        return _xml.escape(clean)

    # Layout metrics
    width = 1120
    row_h = 128
    pad_y = 66
    n = max(1, len(topics))
    height = max(360, pad_y * 2 + n * row_h)
    root_x, root_y, root_w, root_h = 36, height // 2 - 44, 240, 88
    branch_x, branch_w = 344, 290
    detail_x, detail_w = 690, 392

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        '<defs>',
        '  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#faf7f1"/><stop offset="100%" stop-color="#eff3fa"/></linearGradient>',
        '  <linearGradient id="rootGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#162038"/><stop offset="100%" stop-color="#273a63"/></linearGradient>',
        '</defs>',
        f'<rect width="{width}" height="{height}" rx="18" fill="url(#bg)"/>',
        '<text x="36" y="38" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="14" font-weight="700" fill="#566583">萤窗 Glowworm · 课程结构与错题复盘导图</text>',
        f'<text x="{width - 36}" y="38" text-anchor="end" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="12" fill="#79869e">生成时间：{esc(now_iso()[:16], 24)} · 主题 {len(topics)} · 待回炉错题 {len(rq_items)}</text>',
    ]

    palette = ["#234373", "#1d6b57", "#8c4a27", "#5b3b8c", "#2d5f8b", "#9b3b5a"]
    for idx, t in enumerate(topics):
        cy = pad_y + idx * row_h + row_h // 2
        col = palette[idx % len(palette)]
        tid = str(t.get("id") or f"T{idx+1:02d}")
        wcnt = wrong_by_tid.get(tid, 0)
        passed = bool((progress.get("topics") or {}).get(tid, {}).get("teach_ai_passed"))

        # Curve: Root -> Topic
        x1, y1 = root_x + root_w, root_y + root_h // 2
        x2, y2 = branch_x, cy
        cx1, cx2 = x1 + 42, x2 - 42
        parts.append(f'<path d="M {x1} {y1} C {cx1} {y1}, {cx2} {y2}, {x2} {y2}" fill="none" stroke="{col}" stroke-width="2.4" opacity="0.58"/>')

        # Curve: Topic -> Detail Card
        dx1, dx2 = branch_x + branch_w, detail_x
        parts.append(f'<path d="M {dx1} {cy} C {dx1+26} {cy}, {dx2-26} {cy}, {dx2} {cy}" fill="none" stroke="{col}" stroke-width="1.8" stroke-dasharray="5 3" opacity="0.65"/>')

        # Topic Node
        ty = cy - 36
        parts.append(f'<rect x="{branch_x}" y="{ty}" width="{branch_w}" height="72" rx="12" fill="#ffffff" stroke="{col}" stroke-width="2"/>')
        parts.append(f'<rect x="{branch_x}" y="{ty}" width="8" height="72" rx="4" fill="{col}"/>')
        t_label = f"{idx + 1}. {t.get('title', tid)}"
        parts.append(f'<text x="{branch_x + 20}" y="{ty + 27}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="14" font-weight="700" fill="#182238">{esc(t_label, 18)}</text>')
        status_txt = "✓ 已通过模拟教 AI" if passed else (f"⚠ 待回炉 {wcnt} 题" if wcnt else "待刷题与反解验收")
        status_col = "#15803d" if passed else ("#be123c" if wcnt else "#64748b")
        parts.append(f'<text x="{branch_x + 20}" y="{ty + 52}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="12" font-weight="600" fill="{status_col}">{esc(status_txt, 22)}</text>')

        # Detail Card (Acceptance criteria + Pitfalls)
        dy = cy - 48
        ac_list = t.get("acceptance_criteria") or []
        line1 = f"验收：{ac_list[0]}" if ac_list else f"要点：{(t.get('core_points') or ['掌握核心逻辑'])[0]}"
        line2 = f"核心式：{t.get('key_formula')}" if t.get("key_formula") else (f"验收2：{ac_list[1]}" if len(ac_list) > 1 else f"简介：{t.get('brief', '')}")
        line3 = f"避坑：{t.get('pitfalls') or '注意审题条件与边界'}"
        parts.append(f'<rect x="{detail_x}" y="{dy}" width="{detail_w}" height="96" rx="11" fill="#ffffff" stroke="#d9e0ec" stroke-width="1.4"/>')
        parts.append(f'<text x="{detail_x + 14}" y="{dy + 26}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="12" font-weight="600" fill="#1e293b">{esc(line1, 31)}</text>')
        parts.append(f'<text x="{detail_x + 14}" y="{dy + 52}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="11.5" fill="#475569">{esc(line2, 33)}</text>')
        parts.append(f'<text x="{detail_x + 14}" y="{dy + 78}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="11.5" fill="#b91c1c">{esc(line3, 33)}</text>')

    # Root Node (drawn last on top)
    parts.append(f'<rect x="{root_x}" y="{root_y}" width="{root_w}" height="{root_h}" rx="16" fill="url(#rootGrad)"/>')
    parts.append(f'<text x="{root_x + root_w//2}" y="{root_y + 38}" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="15.5" font-weight="700" fill="#fffaf0">{esc(title, 13)}</text>')
    parts.append(f'<text x="{root_x + root_w//2}" y="{root_y + 64}" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="11.5" fill="#f3cf82">目标 {int(spec.get("target_score") or load_learner_profile().get("target_score") or 75)} 分 · 四级知识图谱</text>')
    parts.append('</svg>')

    out_dir = dest_dir or share_root_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{safe_filename(title)}_复盘思维导图.svg"
    atomic_write_text(out, "\n".join(parts))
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
    ".mac_app_profile",
    ".win_app_profile",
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
    ".api_config.json",
    "learner_profile.json",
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
    import html as _html
    title = spec.get("course_title") or course_dir.name
    safe_title = _html.escape(str(title), quote=True)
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

