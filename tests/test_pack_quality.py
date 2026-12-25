# -*- coding: utf-8 -*-
import copy
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import pack_quality as pq  # noqa: E402

PROMPT = (ROOT / "references" / "bootstrap-prompt.md").read_text(encoding="utf-8")
EXAMPLE = json.loads(re.search(r"^```json\n(\{\n.*?^\})\n```", PROMPT, re.S | re.M).group(1))


def codes(spec, level="errors"):
    return {row["code"] for row in pq.check_pack(spec)[level]}


class Quality(unittest.TestCase):
    def setUp(self):
        self.c = copy.deepcopy(EXAMPLE)
        self.q = self.c["questions"][0]

    def test_prompt_example_meets_its_own_standard(self):
        self.assertEqual(codes(self.c), set())
        self.assertEqual(codes(self.c, "warnings"), {"topic_thin"})  # 示例题量本来就是缩减的

    def test_empty_or_wrong_shape_never_crashes(self):
        for bad in ({}, [], None, {"topics": "x", "questions": [1, None], "knowledge_system": []}, {"topics": [{}], "questions": [{}]}):
            self.assertFalse(pq.check_pack(bad)["ok"])

    def test_broken_questions_are_errors(self):
        for change, code in (
            ({"answer": "E"}, "choice_answer"), ({"answer": ""}, "answer_missing"), ({"topic_id": "T9"}, "topic_unknown"),
            ({"stem": "题干"}, "stem_missing"), ({"options": ["A. 1", "B. 1", "C. 2"]}, "choice_duplicate"),
            ({"type": "choice | fill"}, "type_invalid"), ({"id": "T01-Q02"}, "question_id"),
            ({"stem": "求 $\\lim_{x\\to0}\\frac{\\sin 3x}{x}$"}, "example_in_bank"),
        ):
            with self.subTest(code=code):
                c = copy.deepcopy(self.c)
                c["questions"][0].update(change)
                self.assertIn(code, codes(c))

    def test_options_differing_only_in_sign_are_not_duplicates(self):
        self.q["options"] = ["A. $x+1$", "B. $x-1$", "C. $-x$", "D. $x$"]
        self.assertNotIn("choice_duplicate", codes(self.c))

    def test_multi_answer_and_answer_text_accepted(self):
        for answer in ("AC", "A、C", "$\\frac12$", "B. $\\frac12$"):
            self.q["answer"] = answer
            self.assertNotIn("choice_answer", codes(self.c), answer)

    def test_weak_questions_are_warnings(self):
        for change, code in (
            ({"option_notes": {"A": "x"}}, "option_notes_missing"), ({"option_notes": {"A": "粗心", "C": "粗心", "D": "粗心"}}, "option_notes_vague"),
            ({"explanation": "B 项正确，A 项错误"}, "letter_reference"),
            ({"options": ["A. 0", "B. 先判型，再用等价无穷小化简得到二分之一", "C. 1", "D. 不存在"]}, "longest_answer"),
            ({"options": ["A. 0", "B. 1/2", "C. 1", "D. 以上都不对"]}, "all_of_above"),
        ):
            with self.subTest(code=code):
                c = copy.deepcopy(self.c)
                c["questions"][0].update(change)
                self.assertIn(code, codes(c, "warnings"))

    def test_leaking_hint_and_missing_rubric(self):
        self.c["final_questions"][0].update(answer="洛必达法则", hint="用洛必达法则试试")
        self.c["questions"][1].pop("rubric")
        self.assertLessEqual({"hint_leaks", "rubric_missing"}, codes(self.c, "warnings"))

    def test_map_links(self):
        m = self.c["knowledge_system"]["map"]
        m["edges"].append({"from": "N1", "to": "N9"})
        m["nodes"].append({"id": "N4", "label": "孤岛", "topic_id": "T7"})
        self.assertLessEqual({"map_edge_unknown", "map_topic_unknown"}, codes(self.c))
        self.assertLessEqual({"map_edge_label", "map_isolated"}, codes(self.c, "warnings"))

    def test_single_backslash_formula_is_caught(self):
        self.q["stem"] = json.loads('"$\\frac{1}{2}$"')
        self.assertIn("latex_escape", codes(self.c))
        self.q["stem"] = "for i in x:\n\tprint(i)"  # 代码里的制表符是正常的
        self.assertNotIn("latex_escape", codes(self.c))


class Paste(unittest.TestCase):
    @staticmethod
    def block(obj):
        return "说明\n```json\n" + json.dumps(obj, ensure_ascii=False) + "\n```\n"

    def test_parts_merge_and_later_part_replaces_same_id(self):
        sk = {k: v for k, v in EXAMPLE.items() if k not in ("questions", "final_questions")}
        fixed = {**EXAMPLE["questions"][0], "answer": "C"}
        obj, err = pq.parse_pasted_course(self.block(sk) + self.block({"questions": EXAMPLE["questions"]}) + self.block({"questions": [fixed]}))
        self.assertEqual(err, "")
        self.assertEqual([q["id"] for q in obj["questions"]], ["T01-Q01", "T01-Q02"])
        self.assertEqual(obj["questions"][0]["answer"], "C")
        self.assertEqual(obj["course_title"], EXAMPLE["course_title"])

    def test_truncated_reply_is_reported_not_half_imported(self):
        obj, err = pq.parse_pasted_course(self.block({"topics": [{"id": "T1"}]}) + '```json\n{"questions": [{"id": "Q1", "st')
        self.assertIsNone(obj)
        self.assertIn("没有写完", err)

    def test_single_backslashes_repaired(self):
        obj, _ = pq.parse_pasted_course('```json\n{"topics":[{"title":"$\\frac12 \\sum \\nabla \\times$ \\nStep \\"x\\" \\\\beta"}]}\n```')
        self.assertEqual(obj["topics"][0]["title"], '$\\frac12 \\sum \\nabla \\times$ \nStep "x" \\beta')

    def test_score_block_still_works(self):
        self.assertEqual(pq.parse_pasted_course('点评……\n```json\n{"action":"teach_score","raw_score":88}\n```')[0]["raw_score"], 88)
        self.assertIsNone(pq.parse_pasted_course("没有代码块")[0])


class Cli(unittest.TestCase):
    def test_check_merges_files_without_server(self):
        with tempfile.TemporaryDirectory() as d:
            sk = Path(d) / "0.json"
            qs = Path(d) / "1.json"
            sk.write_text(json.dumps({k: v for k, v in EXAMPLE.items() if k != "questions"}), encoding="utf-8")
            qs.write_text(json.dumps({"questions": EXAMPLE["questions"]}), encoding="utf-8")
            run = lambda *a: json.loads(subprocess.run([sys.executable, str(ROOT / "scripts" / "cli.py"), "check", *a], capture_output=True, text=True, encoding="utf-8").stdout)
            self.assertTrue(run(str(sk), str(qs))["ok"])
            self.assertFalse(run(str(sk))["ok"])
            qs.write_text("{", encoding="utf-8")
            self.assertEqual(run(str(sk), str(qs))["errors"][0]["code"], "json_invalid")


if __name__ == "__main__":
    unittest.main()
