#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""填空题的文字比对：外语里哪些差异可以放过，哪些就是错（纯逻辑）。

放过：全半角、弯直引号、句末标点、大小写（附提醒）、打不出变音时写成 ae/oe/ue/ss。
不放过：schon/schön、か/が 这类换了一个字母就换了意思的写法，以及词尾、分写连写。
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any, Iterable, List, Tuple

LANGUAGES = {
    "de": "德语", "en": "英语", "ja": "日语", "fr": "法语",
    "es": "西班牙语", "ru": "俄语", "ko": "韩语", "it": "意大利语", "pt": "葡萄牙语",
}
_ALIASES = {
    "german": "de", "deutsch": "de", "德文": "de", "english": "en", "英文": "en", "japanese": "ja", "日文": "ja", "jp": "ja",
    "french": "fr", "法文": "fr", "spanish": "es", "西语": "es", "russian": "ru", "俄文": "ru", "korean": "ko", "韩文": "ko", "kr": "ko",
    **{name: code for code, name in LANGUAGES.items()},
}
_QUOTES = str.maketrans({"’": "'", "‘": "'", "ʼ": "'", "´": "'", "`": "'", "“": '"', "”": '"', "„": '"', "–": "-", "—": "-"})
_UMLAUT = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "Ä": "Ae", "Ö": "Oe", "Ü": "Ue", "ẞ": "SS"})
_WORD = re.compile(r"[^\W_]+(?:['-][^\W_]+)*")


def language_code(value: Any) -> str:
    """把「德语 / German / de-DE」统一成 de；认不出来时返回空串。"""
    text = str(value or "").strip().lower()
    base = re.split(r"[-_]", text)[0]
    return base if base in LANGUAGES else _ALIASES.get(text, "")


def _base(value: Any, lang: str) -> str:
    text = unicodedata.normalize("NFKC", str(value or "")).translate(_QUOTES).strip()
    # 数学里的 3! 与 3 不同，所以只有外语题才忽略句末的 ! ?
    return re.sub(r"(?<=\w)\s*[.。]+$" if not lang else r"(?<=\w)\s*[.。!！?？]+$", "", text)


def _key(text: str) -> str:
    return "".join(text.casefold().split())


def _drop_accents(text: str) -> str:
    """只去掉拉丁字母上的重音；日语浊点、俄语 й 是另一个字母，不能去。"""
    out: List[str] = []
    for ch in unicodedata.normalize("NFD", text):
        if unicodedata.category(ch) == "Mn" and out and "a" <= out[-1][0].lower() <= "z":
            continue
        out.append(ch)
    return unicodedata.normalize("NFC", "".join(out)).replace("ё", "е").replace("Ё", "Е")


def compare(given: Any, refs: Iterable[Any], lang: str = "", tolerant: bool = True, case_sensitive: bool = False) -> Tuple[bool, str]:
    """返回 (对不对, 提醒)。答对时的提醒是写法上的小问题，答错时说明差在哪。"""
    raw = _base(given, lang)
    if not _key(raw):
        return False, ""
    miss = ""
    for ref in refs:
        shown, want = str(ref).strip(), _base(ref, lang)
        ok, note = _compare_one(raw, want, shown, lang, tolerant, case_sensitive)
        if ok:
            return True, note
        miss = miss or note
    return False, miss


def _compare_one(raw: str, want: str, shown: str, lang: str, tolerant: bool, case_sensitive: bool) -> Tuple[bool, str]:
    words, want_words = _WORD.findall(raw), _WORD.findall(want)
    same_words = bool(want_words) and [w.casefold() for w in words] == [w.casefold() for w in want_words]
    if _key(raw) == _key(want) or (lang and same_words):
        if case_sensitive and words != want_words:
            return False, f"大小写不对，应为「{shown}」。"
        if not lang or lang in ("ja", "ko"):
            return True, ""
        if not same_words:
            return False, f"拼写对，但分写和连写不对，应为「{shown}」。"
        if words != want_words:
            return True, f"规范写法：{shown}"
        if _key(raw) != _key(want):
            return True, f"规范写法：{shown}"
        return True, ""

    if _key(raw.translate(_UMLAUT)) == _key(want.translate(_UMLAUT)):
        return (True, f"规范写法：{shown}") if tolerant else (False, f"变音字母不对，应为「{shown}」。")
    if _key(_drop_accents(raw)) == _key(_drop_accents(want)):
        if _key(_drop_accents(raw.translate(_UMLAUT))) != _key(_drop_accents(want.translate(_UMLAUT))):
            return False, f"只差变音符号，但意思会变，应为「{shown}」。打不出来时可以写 ae / oe / ue / ss。"
        return (True, f"注意重音符号：{shown}") if tolerant else (False, f"重音符号不对，应为「{shown}」。")
    return False, _locate(words, want_words, shown) if lang else ""


def _locate(words: List[str], want: List[str], shown: str) -> str:
    """只指出能确定的差别；说不准就留空，由通用的对照提示处理。"""
    if not want or len(words) != len(want):
        return ""
    wrong = [(a, b) for a, b in zip(words, want) if a.casefold() != b.casefold()]
    if len(wrong) != 1:
        if sorted(w.casefold() for w in words) == sorted(w.casefold() for w in want):
            return f"用词都对，语序不对，应为「{shown}」。"
        if sorted(_drop_accents(w).casefold() for w in words) == sorted(_drop_accents(w).casefold() for w in want):
            return f"语序不对，变音或重音符号也要检查，应为「{shown}」。"
        return ""
    a, b = wrong[0]
    stem = 0
    while stem < min(len(a), len(b)) and a[stem].casefold() == b[stem].casefold():
        stem += 1
    if stem >= 3 and max(len(a), len(b)) - stem <= 3:
        return f"词干对了，词尾不对：你写的是「{a}」，应为「{b}」。"
    return f"只错了一个词：你写的是「{a}」，应为「{b}」。" if len(want) > 1 else ""
