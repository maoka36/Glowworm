#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""课程 JSON 的合并、截断识别与质检（纯逻辑，不联网、不写文件）。

errors：导入后会坏掉或教错的问题，必须先改。
warnings：能用但影响学习效果的问题，建议改完再导入。
只检查能用规则判断的部分；答案对不对仍要由出题方重新解一遍。
"""

from __future__ import annotations

import json
import re
from typing import Any, Dict, Iterable, List, Optional, Tuple

import lang_rules
import study_engine as se

LIST_FIELDS = ("passages", "exam_modes", "focus_audit", "glossary", "study_segments", "topics", "questions", "final_questions")
QUESTION_TARGET = 10
_PLACEHOLDERS = {"题干", "课程名", "课程名称", "大主题名称", "答案", "可核对答案", "术语", "术语名", "分段标题", "模块名", "...", "…"}
_VAGUE_NOTE = re.compile(r"^(粗心|马虎|概念不清|概念混淆|理解错误|计算错误|记忆错误|干扰项|错误选项|错误|不正确|不对)[。.！!]*$")
_ALL_ABOVE = re.compile(r"以上(都|均|全)|上述(都|均|全)|都不对|都正确|全对|全错|all of the above|none of the above", re.I)
_HYPE = re.compile(r"(?<!不)必考|稳过|押中|包过")
_BROKEN_LATEX = re.compile(r"[\x08\x0c]|\t(?:imes|heta|ext|an|au|o)\b|\r(?:ight|ho|m)\b")
_LABEL = re.compile(r"^\s*([A-Ha-h])\s*[.、:：)）．]\s*")


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _dicts(value: Any) -> List[Dict[str, Any]]:
    return [x for x in value if isinstance(x, dict)] if isinstance(value, list) else []


def _plain(value: Any) -> str:
    return re.sub(r"[\s\W_]+", "", _text(value)).casefold()


# ---------------------------------------------------------------- 合并与解析

def merge_packs(parts: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    """把分段生成的多个 JSON 合成一份：列表追加，同 id 的条目以后出现的为准。"""
    out: Dict[str, Any] = {}
    for part in parts:
        for key, value in part.items():
            if key in LIST_FIELDS and isinstance(value, list):
                rows = out.setdefault(key, [])
                index = {r["id"]: i for i, r in enumerate(rows) if isinstance(r, dict) and r.get("id")}
                for row in value:
                    rid = row.get("id") if isinstance(row, dict) else None
                    if rid and rid in index:
                        rows[index[rid]] = row
                    elif rid or row not in rows:
                        rows.append(row)
                        if rid:
                            index[rid] = len(rows) - 1
            elif value or key not in out:
                out[key] = value
    return out


def _escape_latex_backslashes(raw: str) -> str:
    # 合法转义里只保留 \" \\ \/ \n \uXXXX；\frac \times \beta \nabla 这类是漏写了一个反斜杠
    return re.sub(r'\\(\\|"|/|n(?!abla|eq|eg|otin|mid|(?:e|i|u|ot)(?![a-zA-Z]))|u[0-9a-fA-F]{4})|\\', lambda m: m.group(0) if m.group(1) else "\\\\", raw)


def _load(raw: str) -> Any:
    raw = raw.strip()
    # 先按「公式漏写反斜杠」修：否则 \frac 会被当成换页符加 rac，不报错却是坏的
    for candidate in (_escape_latex_backslashes(raw), raw):
        try:
            return json.loads(candidate, strict=False)
        except ValueError:
            continue
    return None


def _load_object(raw: str) -> Optional[Dict[str, Any]]:
    obj = _load(raw)
    return obj if isinstance(obj, dict) else None


def parse_question_list(raw_text: str) -> List[Dict[str, Any]]:
    text = raw_text or ""
    return _dicts(_load(text[text.find("["): text.rfind("]") + 1]))


def is_course_part(obj: Dict[str, Any]) -> bool:
    return any(isinstance(obj.get(k), list) for k in LIST_FIELDS)


def parse_pasted_course(raw_text: str) -> Tuple[Optional[Dict[str, Any]], str]:
    """从网页 AI 的一段或多段回复里取出课程。返回 (课程, 错误说明)。"""
    text = (raw_text or "").strip()
    whole = _load_object(text)
    if whole is not None:
        return whole, ""
    chunks = re.split(r"```[^\n`]*\n?", text)
    fenced = chunks[1::2]
    unfinished = len(chunks) % 2 == 0  # 最后一个代码块没有收尾
    found, broken = [], 0
    for chunk in fenced:
        obj = _load_object(chunk)
        if obj is not None:
            found.append(obj)
        elif "{" in chunk:
            broken += 1
    if not fenced and "{" in text:
        obj = _load_object(text[text.find("{"): text.rfind("}") + 1])
        if obj is not None:
            found.append(obj)
        else:
            broken, unfinished = 1, text.count("{") > text.count("}")
    if found and not any(is_course_part(x) for x in found):
        return found[0], ""  # 评分等单条指令，不需要合并
    if broken:
        if unfinished:
            return None, "最后一段 JSON 没有写完（多半是回复太长被截断）。请让 AI「把最后一段重新完整输出」，再把全部代码块一起粘贴。"
        return None, "有一段 JSON 格式不正确。请让 AI「检查引号、逗号和反斜杠后，重新输出这一段」。"
    if not found:
        return None, "没有找到 JSON 代码块。请把 AI 回复里 ```json 开头的内容完整复制过来。"
    return (found[0] if len(found) == 1 else merge_packs(found)), ""


# ---------------------------------------------------------------- 质检

class _Report:
    def __init__(self) -> None:
        self.rows: Dict[Tuple[str, str], Dict[str, Any]] = {}

    def add(self, level: str, code: str, message: str, where: Any = "") -> None:
        row = self.rows.setdefault((level, code), {"code": code, "message": message, "count": 0, "where": []})
        row["count"] += 1
        where = _text(where)
        if where and where not in row["where"] and len(row["where"]) < 12:
            row["where"].append(where)

    def level(self, name: str) -> List[Dict[str, Any]]:
        return [row for (level, _), row in self.rows.items() if level == name]


def _answer_letters(q: Dict[str, Any], options: List[str]) -> List[str]:
    """选择题答案对应的选项字母；对不上返回空列表。"""
    answer = _text(q.get("answer"))
    letters = [chr(65 + i) for i in range(len(options))]
    compact = re.sub(r"[\s,，、;；]+", "", answer).upper()
    if compact and all(ch in letters for ch in compact) and len(set(compact)) == len(compact):
        return list(compact)
    head = _LABEL.match(answer)
    if head and head.group(1).upper() in letters:
        return [head.group(1).upper()]
    bodies = [_plain(_LABEL.sub("", o)) for o in options]
    return [letters[bodies.index(_plain(answer))]] if _plain(answer) and _plain(answer) in bodies else []


def _check_choice(q: Dict[str, Any], qid: str, rep: _Report, lang: bool = False) -> None:
    raw = q.get("options")
    options = [_text(o) for o in raw] if isinstance(raw, list) else []
    if len(options) < 3:
        rep.add("error", "choice_options", "选择题至少要有 3 个选项", qid)
        return
    letters = _answer_letters(q, options)
    if not letters:
        rep.add("error", "choice_answer", "答案对不上任何选项，单选填 A/B/C/D，多选连写如 AC", qid)
        return
    # 只去空白再比较：$x+1$ 与 $x-1$ 只差符号，不能当成重复
    bodies = [_LABEL.sub("", o).strip() for o in options]
    # 外语里分写和连写本身就是考点（aufzustehen / auf zu stehen），只合并连续空格
    gap = " " if lang else ""
    if len({re.sub(r"\s+", gap, b) for b in bodies}) < len(bodies):
        rep.add("error", "choice_duplicate", "有两个选项内容相同", qid)
    if any(_ALL_ABOVE.search(b) for b in bodies):
        rep.add("warning", "all_of_above", "不要用「以上都对 / 都不对」，换成一个具体的错误", qid)
    if len(letters) == 1:
        idx = ord(letters[0]) - 65
        others = [len(b) for i, b in enumerate(bodies) if i != idx]
        if len(bodies[idx]) >= 12 and len(bodies[idx]) > 1.35 * max(others):
            rep.add("warning", "longest_answer", "正确选项明显最长，不看题也能猜中；压短它，或把干扰项写得同样具体", qid)
    notes = q.get("option_notes")
    if isinstance(notes, list):
        notes = {chr(65 + i): v for i, v in enumerate(notes)}
    notes = {str(k).strip().upper()[:1]: _text(v) for k, v in notes.items()} if isinstance(notes, dict) else {}
    wrong = [chr(65 + i) for i in range(len(options)) if chr(65 + i) not in letters]
    if any(not notes.get(w) for w in wrong):
        rep.add("warning", "option_notes_missing", "每个错误选项都要在 option_notes 写明「选它的人误以为什么」", qid)
    elif any(_VAGUE_NOTE.match(notes[w]) for w in wrong):
        rep.add("warning", "option_notes_vague", "option_notes 不能只写「粗心 / 概念不清」，要写出具体的错误想法", qid)
    if se.refers_to_option_letters(q):
        rep.add("warning", "letter_reference", "解析里不要写「B 项」，改写选项内容；否则无法打乱选项顺序", qid)


_BLANK = re.compile(r"_{2,}")


def _check_cloze(q: Dict[str, Any], stem: str, qid: str, rep: _Report) -> str:
    """返回拼好的答案，供后面的通用检查使用。"""
    blanks = [b if isinstance(b, dict) else {"answer": b} for b in q.get("blanks") or []] if isinstance(q.get("blanks"), list) else []
    answers = [_text(b.get("answer")) for b in blanks]
    holes = len(_BLANK.findall(stem))
    if not blanks or holes != len(blanks):
        rep.add("error", "blanks_mismatch", f"题干有 {holes} 个空（____），blanks 有 {len(blanks)} 个，必须一一对应", qid)
    if any(not a for a in answers):
        rep.add("error", "blank_answer_missing", "有的空没写答案；不加词尾的空写 -", qid)
    if any("|" in a for a in answers):
        rep.add("error", "blank_answer_pipe", "一个空的答案里不能有 |，其他写法放进该空的 accepted_answers", qid)
    if len(blanks) > 10:
        rep.add("warning", "cloze_too_long", "一题超过 10 个空，错一个就整题重来，请按语义拆成几题", qid)
    return " | ".join(answers)


def _check_question(q: Dict[str, Any], qid: str, topic_ids: set, rep: _Report, lang: bool = False) -> None:
    stem, answer = _text(q.get("stem")), _text(q.get("answer"))
    kind = _text(q.get("type")).lower()
    if not stem or stem in _PLACEHOLDERS:
        rep.add("error", "stem_missing", "题干为空，或照抄了模板里的占位文字", qid)
    if "|" in kind:
        rep.add("error", "type_invalid", "type 只能填一个值：choice、fill、cloze、short 或 occlusion", qid)
    if kind == "cloze" or q.get("blanks"):
        answer = _check_cloze(q, stem, qid, rep)
    elif kind == "fill" and len(_BLANK.findall(stem)) > 1:
        rep.add("warning", "fill_many_blanks", "题干里有好几个空，请改用 type=cloze，并用 blanks 逐空写答案", qid)
    if kind == "occlusion":
        if not (q.get("image") and _dicts(q.get("boxes"))):
            rep.add("error", "occlusion_incomplete", "遮图题必须同时有 image 和 boxes", qid)
    elif not answer or answer in _PLACEHOLDERS:
        rep.add("error", "answer_missing", "缺少答案", qid)
    if _text(q.get("topic_id")) not in topic_ids:
        rep.add("error", "topic_unknown", "topic_id 不在 topics 里，这道题不会出现在任何章节", qid)
    if kind == "choice":
        _check_choice(q, qid, rep, lang)
    if kind == "short" and not _dicts_or_text(q.get("rubric")):
        rep.add("warning", "rubric_missing", "简答题要用 rubric 列出 2～4 个得分点，否则没法按点批改", qid)
    if not _text(q.get("explanation")) and not _dicts_or_text(q.get("steps")):
        rep.add("warning", "explanation_missing", "缺少解析或步骤，答错后学不到东西", qid)
    hint = _text(q.get("hint"))
    options = q.get("options") if isinstance(q.get("options"), list) else []
    target = answer
    if kind == "choice" and options:
        letters = _answer_letters(q, [_text(o) for o in options])
        target = _LABEL.sub("", _text(options[ord(letters[0]) - 65])) if letters else ""
    if not hint:
        rep.add("warning", "hint_missing", "缺少 hint，只写第一步往哪想", qid)
    elif len(_plain(target)) >= 3 and _plain(target) in _plain(hint):
        rep.add("warning", "hint_leaks", "hint 里直接出现了答案", qid)
    src = q.get("source")
    if not isinstance(src, dict) or not _text(src.get("from")):
        rep.add("warning", "source_missing", "缺少 source.from（原题 / 改编 / 自编 / 补充）", qid)
    elif _text(src.get("from")) == "原题" and not _text(src.get("file")):
        rep.add("warning", "source_file_missing", "标了「原题」却没写来自哪个文件", qid)


def question_errors(q: Dict[str, Any]) -> List[Dict[str, Any]]:
    """单题能不能用；只返回错误，不含建议。"""
    rep = _Report()
    _check_question(q, _text(q.get("id")), {_text(q.get("topic_id"))}, rep, bool(_text(q.get("lang"))))
    return rep.level("error")


def _dicts_or_text(value: Any) -> List[str]:
    return [_text(x) for x in value if _text(x)] if isinstance(value, list) else []


def _all_text(value: Any) -> str:
    if isinstance(value, dict):
        return "\n".join(_all_text(v) for v in value.values())
    if isinstance(value, list):
        return "\n".join(_all_text(v) for v in value)
    return _text(value) if isinstance(value, str) else ""


def _check_map(spec: Dict[str, Any], topic_ids: set, rep: _Report) -> None:
    system = spec.get("knowledge_system")
    graph = system.get("map") if isinstance(system, dict) else None
    nodes = _dicts(graph.get("nodes")) if isinstance(graph, dict) else []
    edges = _dicts(graph.get("edges")) if isinstance(graph, dict) else []
    if not nodes:
        rep.add("warning", "map_missing", "缺少知识导图 knowledge_system.map")
        return
    ids = [_text(n.get("id")) for n in nodes]
    if len(set(ids)) < len(ids) or "" in ids:
        rep.add("error", "map_node_id", "导图节点的 id 有空缺或重复")
    linked = set()
    for e in edges:
        a, b = _text(e.get("from")), _text(e.get("to"))
        if a not in ids or b not in ids:
            rep.add("error", "map_edge_unknown", "导图连线指向了不存在的节点", f"{a}→{b}")
        linked.update((a, b))
        if not _text(e.get("label")):
            rep.add("warning", "map_edge_label", "导图连线要写关系词，让「起点 + 关系词 + 终点」读起来是一句话", f"{a}→{b}")
    for n in nodes:
        if len(nodes) > 1 and _text(n.get("id")) not in linked:
            rep.add("warning", "map_isolated", "导图里有没连上任何线的孤立节点", n.get("label"))
        if _text(n.get("topic_id")) and _text(n.get("topic_id")) not in topic_ids:
            rep.add("error", "map_topic_unknown", "导图节点的 topic_id 不在 topics 里", n.get("id"))
    covered = {_text(n.get("topic_id")) for n in nodes} | set(ids)
    for tid in sorted(topic_ids - covered):
        rep.add("warning", "map_topic_missing", "这个大主题没有对应的导图节点（用 topic_id 关联），导图上点不进去", tid)


_FAKE_UMLAUT = re.compile(r"\b(?:fuer|ueber\w*|koenn\w+|moecht\w+|moeg\w+|muess\w+|wuerd\w+|waehrend|schoen\w*|spaet\w*|natuerlich|groess\w+|hoer\w+|zurueck\w*)\b", re.I)
_DE_NOUN = re.compile(r"^[A-ZÄÖÜ][a-zäöüß]+$")


def _check_language(spec: Dict[str, Any], questions: List[Dict[str, Any]], rep: _Report) -> None:
    raw = _text(spec.get("language"))
    code = lang_rules.language_code(raw)
    is_lang = bool(code) or "language-grammar" in _dicts_or_text(spec.get("exam_modes"))
    if raw and not code:
        rep.add("warning", "language_unknown", "language 认不出来，请填 de、en、ja、fr、es、ru、ko、it 或 pt", raw)
    if is_lang and not raw:
        rep.add("warning", "language_missing", "外语课要填 language（如 de、en），否则判不出词尾、变音和大小写的错误")
    passage_ids = {_text(p.get("id")) for p in _dicts(spec.get("passages")) if _text(p.get("text"))}
    for q in questions:
        ref = _text(q.get("passage_id"))
        if ref and ref not in passage_ids:
            rep.add("error", "passage_unknown", "passage_id 在 passages 里找不到，做题时看不到短文", q.get("id"))
    if not is_lang:
        return
    written = [q for q in questions if _text(q.get("type")).lower() not in ("choice", "occlusion")]
    if len(questions) >= QUESTION_TARGET and len(written) * 10 < len(questions) * 4:
        rep.add("warning", "lang_too_passive", "外语课至少 4 成题要自己写出来（填词形、改句、翻译），只做选择题练不会输出")
    if code == "de":
        found = _FAKE_UMLAUT.findall(_all_text(spec))
        if found:
            rep.add("warning", "umlaut_ascii", "德语要写 ä ö ü ß，不要写成 ae oe ue ss", "、".join(sorted(set(found))[:6]))
        for g in _dicts(spec.get("glossary")):
            term = _text(g.get("term"))
            if _DE_NOUN.match(term) and not re.search(r"\b(der|die|das)\b", _text(g.get("meaning"))):
                rep.add("warning", "noun_article", "德语名词要连同冠词和复数一起给，如「der Termin, -e」", term)


def check_pack(spec: Any) -> Dict[str, Any]:
    rep = _Report()
    if not isinstance(spec, dict):
        rep.add("error", "not_object", "最外层必须是一个 JSON 对象")
        spec = {}
    title = _text(spec.get("course_title"))
    if not title or title in _PLACEHOLDERS:
        rep.add("error", "title_missing", "请填写真实的课程名 course_title")
    topics, chapter, final = _dicts(spec.get("topics")), _dicts(spec.get("questions")), _dicts(spec.get("final_questions"))
    if not topics:
        rep.add("error", "topics_missing", "topics 为空")
    if not chapter:
        rep.add("error", "questions_missing", "questions 为空")

    ids = [_text(t.get("id")) for t in topics]
    if len(set(ids)) < len(ids) or "" in ids:
        rep.add("error", "topic_id", "大主题的 id 有空缺或重复")
    topic_ids = set(ids) - {""}
    for t in topics:
        tid = t.get("id")
        if not _text(t.get("title")):
            rep.add("error", "topic_title", "大主题缺少标题", tid)
        if len(_dicts_or_text(t.get("acceptance_criteria"))) < 2:
            rep.add("warning", "acceptance_missing", "每个大主题要有 2～3 条能当场检验的 acceptance_criteria", tid)
        if not _text(t.get("pitfalls")):
            rep.add("warning", "pitfalls_missing", "大主题缺少高频易错点 pitfalls", tid)
        n = sum(1 for q in chapter if _text(q.get("topic_id")) == _text(tid))
        if n < QUESTION_TARGET:
            rep.add("warning", "topic_thin", f"章节题不足 {QUESTION_TARGET} 道，不够做间隔回炉和变式", f"{tid}（{n} 题）")

    seen_ids: set = set()
    stems: Dict[str, str] = {}
    for bank, prefix in ((chapter, "Q"), (final, "FQ")):
        for i, q in enumerate(bank, 1):
            qid = _text(q.get("id")) or f"{prefix} 第 {i} 题"
            if qid in seen_ids:
                rep.add("error", "question_id", "题目 id 重复，做题记录会互相覆盖", qid)
            seen_ids.add(qid)
            _check_question(q, qid, topic_ids, rep, bool(_text(spec.get("language"))))
            key = re.sub(r"\s+", "", _text(q.get("stem")))
            if key and key in stems and _text(q.get("type")).lower() != "occlusion":
                rep.add("error", "duplicate_stem", "两道题的题干完全相同", f"{stems[key]} / {qid}")
            stems.setdefault(key, qid)

    if chapter and not final:
        rep.add("warning", "final_missing", "终章题库 final_questions 为空，没有跨主题综合检验")
    elif len(topic_ids) > 1 and len({_text(q.get("topic_id")) for q in final}) == 1:
        rep.add("warning", "final_narrow", "终章题只覆盖了一个大主题")
    levels = [se.parse_level(q.get("level")) for q in chapter + final]
    if 0 in levels:
        rep.add("warning", "level_missing", "每道题要标 level：1 基础、2 变式、3 综合，小窗靠它按目标分数安排必做题", f"{levels.count(0)} 题")
    elif len(chapter) >= QUESTION_TARGET:
        share = {n: sum(se.parse_level(q.get("level")) == n for q in chapter) / len(chapter) for n in (1, 2, 3)}
        if min(share.values()) == 0:
            rep.add("warning", "level_flat", "三种难度都要有，改了目标分数才有题可换")
        elif spec.get("target_score"):
            band = se.score_band(spec["target_score"])
            if band == 60 and share[1] < 0.35:
                rep.add("warning", "level_target", "目标是及格，基础题应占一半左右")
            if band == 90 and share[3] < 0.25:
                rep.add("warning", "level_target", "目标是 90 分以上，综合题应占三到四成")
    kinds = {_text(q.get("type")).lower() for q in chapter}
    if len(chapter) >= QUESTION_TARGET and kinds == {"choice"}:
        rep.add("warning", "only_choice", "全是选择题，请加入需要自己写出答案的填空或简答")

    terms = {_text(g.get("term")) for g in _dicts(spec.get("glossary"))}
    segments = _dicts(spec.get("study_segments"))
    if not segments:
        rep.add("warning", "segments_missing", "缺少开篇讲解 study_segments")
    for seg in segments:
        for p in _dicts(seg.get("points")):
            for term in re.findall(r"\[\[(.+?)\]\]", _text(p.get("text")) + _text(p.get("basic"))):
                if term.strip() not in terms:
                    rep.add("warning", "term_undefined", "[[术语]] 没有写进 glossary，点开没有解释", term)
            for ex in _dicts(p.get("teaching_examples")):
                key = re.sub(r"\s+", "", _text(ex.get("prompt")))
                if key and key in stems:
                    rep.add("error", "example_in_bank", "讲解例题和题库重复，等于提前看过答案", stems[key])
    _check_map(spec, topic_ids, rep)
    _check_language(spec, chapter + final, rep)
    if _BROKEN_LATEX.search(_all_text(spec)):
        rep.add("error", "latex_escape", "公式里的反斜杠要写两个，例如 \\\\frac；只写一个时 JSON 会把它读成控制字符")
    if _HYPE.search(json.dumps(spec, ensure_ascii=False)):
        rep.add("warning", "hype", "出现了「必考 / 稳过」之类的承诺，请只写依据和出现频次")

    errors, warnings = rep.level("error"), rep.level("warning")
    return {
        "ok": not errors,
        "stats": {"topics": len(topics), "chapter_questions": len(chapter), "final_questions": len(final)},
        "errors": errors,
        "warnings": warnings,
    }
