# -*- coding: utf-8 -*-
"""外语判分、短文、专项提示词、端口归属。"""
import json
import os
import re
import socket
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import core_pack as cp  # noqa: E402
import lang_rules  # noqa: E402
import launcher  # noqa: E402
import pack_quality as pq  # noqa: E402
import review_server as rs  # noqa: E402
from test_server_flow import Flow  # noqa: E402


class Cloze(unittest.TestCase):
    Q = {"id": "Z1", "topic_id": "T01", "type": "cloze", "lang": "de",
         "stem": "Das ist ein____ kurz____ Text. Sie geht ____ Kino.",
         "blanks": [{"answer": "-"}, {"answer": "er", "note": "由形容词标出阳性"}, {"answer": "ins", "accepted_answers": ["in das"]}],
         "hint": "看冠词", "explanation": "x", "source": {"from": "自编"}}

    def test_each_blank_is_judged(self):
        q = cp.normalize_question(dict(self.Q))
        self.assertEqual(q["type"], "cloze")
        self.assertTrue(cp.judge_answer(q, "-|er|ins", True)[0])
        self.assertTrue(cp.judge_answer(q, "–|-er|in das", True)[0])
        ok, note = cp.judge_answer(q, "-|en|ins", True)
        self.assertFalse(ok)
        self.assertIn("对了 2 个", note)
        self.assertIn("由形容词标出阳性", note)
        for bad in ("e|er|ins", "|er|ins", "-|er", "-|-|ins", ""):
            self.assertFalse(cp.judge_answer(q, bad, True)[0], bad)

    def test_symbol_answers(self):
        q = cp.normalize_question({**self.Q, "stem": "( ____ ) ( ____ )", "blanks": [{"answer": "+"}, {"answer": "-"}]})
        self.assertTrue(cp.judge_answer(q, "+|-", True)[0])
        self.assertTrue(cp.judge_answer(q, "＋|–", True)[0])
        for bad in ("-|-", "+|+", "?|-"):
            self.assertFalse(cp.judge_answer(q, bad, True)[0], bad)

    def test_quality_check(self):
        def found(**kw):
            return [e["code"] for e in pq.question_errors({**self.Q, **kw})]
        self.assertEqual(found(), [])
        self.assertIn("blanks_mismatch", found(blanks=[{"answer": "a"}]))
        self.assertIn("blanks_mismatch", found(blanks=None))
        self.assertIn("blank_answer_missing", found(blanks=[{"answer": ""}, {"answer": "er"}, {"answer": "ins"}]))

    def test_spacing_is_a_real_difference_in_language_options(self):
        q = {"id": "c", "topic_id": "T01", "type": "choice", "stem": "?", "options": ["A. aufzustehen", "B. auf zu stehen", "C. zu aufstehen"], "answer": "A"}
        self.assertEqual(pq.question_errors({**q, "lang": "de"}), [])
        self.assertIn("choice_duplicate", [e["code"] for e in pq.question_errors(q)])


class Compare(unittest.TestCase):
    def check(self, given, ref, lang, ok, note=""):
        got, msg = lang_rules.compare(given, [ref], lang)
        self.assertEqual(got, ok, (given, ref, msg))
        self.assertIn(note, msg)

    def test_meaning_changing_letters_are_wrong(self):
        for lang in ("de", ""):
            self.check("schon", "schön", lang, False, "变音")
            self.check("konnte", "könnte", lang, False, "变音")
        self.check("か", "が", "ja", False)
        self.check("и", "й", "ru", False)

    def test_harmless_differences_are_accepted(self):
        self.check("schoen", "schön", "de", True, "schön")
        self.check("Strasse", "Straße", "de", True)
        self.check("haus", "Haus", "de", True, "Haus")
        self.check("don’t", "don't", "en", True)
        self.check("Ich komme", "Ich komme.", "de", True)
        self.check("cafe", "café", "fr", True, "重音")
        self.check("ＡＢＣ", "abc", "", True)

    def test_near_miss_says_what_is_wrong(self):
        self.check("mit dem gutem Wein", "mit dem guten Wein", "de", False, "词尾")
        self.check("Gestern ich war krank", "Gestern war ich krank.", "de", False, "语序")
        self.check("Gestern ich habe den Schlussel", "Gestern habe ich den Schlüssel", "de", False, "语序")
        self.check("zumachen", "zu machen", "de", False, "分写")
        self.check("Ich habe gefahren", "Ich bin gefahren", "de", False, "只错了一个词")

    def test_math_is_untouched(self):
        self.check("3", "3!", "", False)
        self.check("1 / 2", "1/2", "", True)
        self.check("x-1", "x+1", "", False)
        self.check("", "a", "", False)

    def test_strict_and_case_sensitive(self):
        self.assertFalse(lang_rules.compare("schoen", ["schön"], "de", tolerant=False)[0])
        self.assertFalse(lang_rules.compare("sie", ["Sie"], "de", case_sensitive=True)[0])

    def test_language_aliases(self):
        for v in ("de", "德语", "German", "de-DE", "德文"):
            self.assertEqual(lang_rules.language_code(v), "de")
        self.assertEqual(lang_rules.language_code("火星语"), "")

    def test_multi_choice_ignores_order(self):
        q = {"options": ["A. a", "B. b", "C. c", "D. d"], "answer": "AC"}
        for ans, ok in (("AC", True), ("C、A", True), ("A", False), ("ABC", False), ("", False)):
            self.assertEqual(cp.matches_answer(q, ans), ok, ans)


def example(code):
    text = (ROOT / f"references/languages/{code}.md").read_text(encoding="utf-8")
    return json.loads(re.search(r"^```json\n(\{\n.*?^\})\n```", text, re.S | re.M).group(1))


class Quality(unittest.TestCase):
    def test_examples_pass(self):
        for code in ("de", "en"):
            report = pq.check_pack(example(code))
            self.assertEqual(report["errors"], [])
            self.assertEqual({w["code"] for w in report["warnings"]}, {"topic_thin"})  # 示例题量是缩减过的

    def test_language_problems_are_reported(self):
        spec = example("de")
        spec["questions"][0]["passage_id"] = "P9"
        spec["glossary"].append({"term": "Termin", "meaning": "约会，fuer 工作"})
        report = pq.check_pack(spec)
        self.assertIn("passage_unknown", {e["code"] for e in report["errors"]})
        self.assertTrue({"umlaut_ascii", "noun_article"} <= {w["code"] for w in report["warnings"]})
        del spec["language"]
        self.assertIn("language_missing", {w["code"] for w in pq.check_pack(spec)["warnings"]})


class Course(Flow):
    """只借用临时目录里的服务，不重复跑父类用例。"""

    def test_import_then_grade(self):
        spec = example("en")
        spec.update(course_title="测试课", language="英语")
        spec["questions"].append({"id": "M", "topic_id": "T01", "type": "choice", "stem": "多选", "options": ["A. a", "B. b", "C. c", "D. d"], "answer": "AC"})
        self.assertTrue(self.post(spec, "/api/agent-import")["ok"])
        bank = {q["id"]: q for q in self.session()[0]["questions"]}
        self.assertTrue(all(q["lang"] == "en" for q in bank.values()))
        self.assertIn("Lin Yue", bank["T01-Q01"]["passage"]["text"])

        def answer(qid, text):
            self.goto(qid)
            self.act("grade_local", question_id=qid, user_answer=text)
            return self.rt["feedback"]
        fb = answer("T01-Q02", "Uncomfortable")
        self.assertTrue(fb["correct"])
        self.assertIn("uncomfortable", fb["note"])
        fb = answer("T01-Q03", "Not only did she knew every department, but she also had two helpful colleagues.")
        self.assertFalse(fb["correct"])
        self.assertIn("knew", fb["error_spot"])
        self.assertTrue(answer("M", "CA")["correct"])

    def test_prompt_by_language(self):
        plain, de, other = (rs.build_bootstrap_prompt(x) for x in ("", "de", "other"))
        self.assertNotIn("外语课专项标准", plain)
        self.assertIn("德语专项", de)
        self.assertNotIn("高等数学", de)
        self.assertIn('"language": "de"', de)
        self.assertIn("外语课专项标准", other)
        self.assertNotIn("德语专项", other)
        for text in (plain, de, other):
            self.assertNotIn("{{", text)
            self.assertNotIn("<!--", text)


for _name in [n for n in dir(Flow) if n.startswith("test_")]:
    setattr(Course, _name, None)
del Flow


class Other(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"<html>hi</html>")

    def log_message(self, *a):
        pass


class Port(unittest.TestCase):
    def test_other_program_is_not_ours(self):
        httpd = HTTPServer(("127.0.0.1", 0), Other)
        threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        with mock.patch.object(launcher, "FIXED_PORT", httpd.server_address[1]):
            self.assertEqual(launcher.port_owner(), "other")

    def test_free_port(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        with mock.patch.object(launcher, "FIXED_PORT", port):
            self.assertEqual(launcher.port_owner(), "free")

    def test_old_version_in_same_folder_is_outdated(self):
        class Old(Other):
            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"ok": true, "pid": 4321}')
        httpd = HTTPServer(("127.0.0.1", 0), Old)
        threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(launcher, "FIXED_PORT", httpd.server_address[1]), \
                mock.patch.object(launcher, "SKILL_DIR", Path(tmp)):
            self.assertEqual(launcher.port_owner(), "other")  # 别的文件夹的旧版，不能动它
            (Path(tmp) / ".server_lock.json").write_text('{"pid": 4321}', encoding="utf-8")
            self.assertEqual(launcher.port_owner(), "outdated")

    def test_env_port(self):
        for raw, want in (("18770", 18770), ("abc", 18765), ("80", 18765), ("", 18765)):
            with mock.patch.dict(os.environ, {"GLOWWORM_PORT": raw}):
                self.assertEqual(launcher.env_port(), want)


if __name__ == "__main__":
    unittest.main()
