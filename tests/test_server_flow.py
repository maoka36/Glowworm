# -*- coding: utf-8 -*-
"""在临时目录启动真实 HTTP 服务，走完整学习流程；不触碰用户的 courses/ 与档案。"""
import copy
from datetime import datetime, timedelta
import http.client
import json
import sys
import tempfile
import threading
import unittest
import zipfile
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import core_pack as cp  # noqa: E402
import llm_client  # noqa: E402
import review_server as rs  # noqa: E402

TOPICS = [{"id": f"T{i}", "title": f"考点{i}", "weight": 92 - i, "pitfalls": f"陷阱{i}"} for i in (1, 2)]


def course():
    qs = []
    for t in ("T1", "T2"):
        qs += [{"id": f"{t}C{i}", "topic_id": t, "type": "choice", "stem": f"{t} 选择 {i}", "options": ["A. aa", "B. bb", "C. cc", "D. dd"],
                "answer": "B", "option_notes": {"A": "误解甲", "C": "误解丙", "D": "误解丁"}} for i in range(3)]
        qs.append({"id": f"{t}S", "topic_id": t, "type": "short", "stem": f"{t} 简答", "answer": "先判型再求导", "rubric": ["判型", "求导"]})
    return {"course_title": "测试课", "topics": copy.deepcopy(TOPICS), "questions": qs,
            "final_questions": [{"id": "F1", "topic_id": "T1", "type": "fill", "stem": "终章", "answer": "1"}]}


class Flow(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        patcher = mock.patch.object(cp, "skill_root_dir", lambda: Path(self.tmp.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        (Path(self.tmp.name) / "ui").symlink_to(Path(__file__).resolve().parent.parent / "ui")
        rs.HUB = rs.HubState()
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), rs.Handler)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.assertTrue(self.post(course(), "/api/agent-import")["ok"])

    def req(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request(method, path, json.dumps(body).encode() if body is not None else None, {"Content-Type": "application/json", **(headers or {})})
        r = c.getresponse()
        out = (r.status, r.headers, r.read())
        c.close()
        return out

    def post(self, body, path="/api/local-interact"):
        return json.loads(self.req("POST", path, body)[2])

    def act(self, kind, **kw):
        return self.post({"type": kind, **kw})

    def session(self):
        return cp.ensure_course_session(Path(self.tmp.name) / "courses" / "测试课")

    @property
    def rt(self):
        return self.session()[2]

    @property
    def progress(self):
        return self.session()[1]

    def edit(self, fn):
        s = self.session()
        fn(*s)
        cp.save_course_session(Path(self.tmp.name) / "courses" / "测试课", *s)

    def goto(self, qid):
        def f(spec, _, rt):
            q = next(q for q in spec["questions"] if q["id"] == qid)
            rt.update({"stage": "practice", "active_topic_id": q["topic_id"], "current_question": q, "feedback": None, "pending_grade": None})
        self.edit(f)

    def answer(self, right=True):
        q = self.rt["current_question"]
        wrong = next(k for k in "ABCD" if k != q["answer"])
        return self.act("grade_local", question_id=q["id"], user_answer=q["answer"] if right else wrong)

    def make_due(self):
        self.edit(lambda _, p, rt: [x.update(scheduled_ts=0) for x in p["review_queue"]])

    # ---- 导入与错因
    def test_import_normalizes_and_wrong_option_gets_own_reason(self):
        spec = self.session()[0]
        self.assertTrue(all(q.get("_options_shuffled") for q in spec["questions"] if q["type"] == "choice"))
        self.goto("T1C0")
        q = self.rt["current_question"]
        key = next(o[0] for o in q["options"] if o[3:] == "cc")
        self.act("grade_local", question_id=q["id"], user_answer=key)
        self.assertEqual(self.rt["feedback"]["error_spot"], "误解丙")
        self.assertEqual(self.rt["feedback"]["topic_pitfall"], "陷阱1")

    # ---- 隔天打开
    def age(self, days):
        """把作答记录往前挪几天，等于隔了几天再打开。"""
        def shift(spec, p, rt):
            back = lambda d: (datetime.strptime(d, "%Y-%m-%d") - timedelta(days=days)).strftime("%Y-%m-%d")
            for st in p["q_stats"].values():
                st["last_ts"] -= days * 86400
                st["first_day"] = back(st["first_day"])
                st["ok_days"] = [back(d) for d in st["ok_days"]]
        self.edit(shift)

    def test_reopen_next_day_after_restart(self):
        self.goto("T1C0")
        self.answer()
        self.goto("T2C0")
        self.answer()
        self.goto("T1C1")
        before = self.progress
        self.age(1)
        rs.HUB = rs.HubState()  # 服务重启：内存里什么都没有
        out = json.loads(self.req("GET", "/api/time-state")[2])
        self.assertEqual(set(out["daily_review_plan"]["check_qids"]), {"T1C0", "T2C0"})
        self.assertEqual((out["resume"]["course"], out["resume"]["question"]["id"]), ("测试课", "T1C1"))
        self.post({"course_slug": "测试课"}, "/api/switch-course")
        self.assertEqual(self.rt["current_question"]["id"], "T1C1")
        self.assertEqual(set(self.progress["q_stats"]), set(before["q_stats"]))
        self.assertTrue(self.act("start_today")["ok"])
        self.assertEqual(self.rt["stage"], "review_queue")
        self.assertIn("隔了一天", self.answer() and self.rt["feedback"]["encouragement"])
        # 抽到一半关掉：剩下那道仍在今天的安排里
        rs.HUB = rs.HubState()
        plan = json.loads(self.req("GET", "/api/time-state")[2])["daily_review_plan"]
        self.assertEqual(len(plan["check_qids"]), 1)

    def test_damaged_save_is_recovered(self):
        self.goto("T1C0")
        self.answer()
        priv = Path(self.tmp.name) / "courses" / "测试课" / ".private_session"
        meta = priv / "course_meta.json"
        meta.write_text('{"spec": {"cour', encoding="utf-8")
        self.assertIn("T1C0", self.progress["q_stats"])          # 一步都没丢
        meta.write_text("", encoding="utf-8")
        (priv / "course_meta.json.bak").write_text("", encoding="utf-8")
        self.assertTrue(self.progress["restored_from"])          # 两份都坏，退回当天快照
        self.assertEqual(len(self.session()[0]["questions"]), 8)
        self.assertTrue(list(priv.glob("course_meta.broken-*")))
        self.post({"target_score": 90, "exam_date": "2099-01-01"}, "/api/profile")
        cp.learner_profile_path().write_text("{", encoding="utf-8")
        self.assertEqual(cp.load_learner_profile()["exam_date"], "2099-01-01")

    def test_reimport_keeps_progress_of_unchanged_questions(self):
        for qid, ok in (("T1C0", True), ("T1C1", False), ("T1C2", True)):
            self.goto(qid)
            self.answer(ok)
        self.edit(lambda _, p, rt: p["topics"]["T1"].update(teach_ai_passed=True))
        new = course()
        new["questions"][0]["id"] = "NEW"            # 只换了题号
        new["questions"][2]["answer"] = "C"          # 改了答案
        res = self.post(new, "/api/agent-import")
        self.assertEqual(res["kept_answered"], 2)
        p = self.progress
        self.assertEqual(set(p["q_stats"]), {"NEW", "T1C1"})
        self.assertEqual([x["qid"] for x in p["review_queue"]], ["T1C1"])
        self.assertTrue(p["topics"]["T1"]["teach_ai_passed"])

    def test_share_zip_has_no_personal_files(self):
        self.post({"target_score": 90}, "/api/profile")
        root = Path(self.tmp.name)
        self.assertTrue((root / "learner_profile.json.bak").is_file())
        names = zipfile.ZipFile(cp.export_skill_zip(root / "share")).namelist()
        self.assertFalse([n for n in names if "learner_profile" in n or "courses/" in n or n.endswith(".bak")])

    # ---- 答案核对
    def test_answer_check(self):
        call = lambda answers=None: self.post({"answers": answers}, "/api/answer-check")
        sheet = call()
        self.assertEqual(len(sheet["questions"]), 9)
        self.assertNotIn("先判型再求导", json.dumps(sheet, ensure_ascii=False))
        self.assertFalse({"answer", "explanation", "option_notes"} & {k for q in sheet["questions"] for k in q})
        spec = self.session()[0]
        q = next(q for q in spec["questions"] if q["id"] == "T1C0")
        res = call({"T1C0": q["answer"], "T1C1": "zz", "T1S": "判型，然后求导", "F1": {"same": True, "why": "x"}, "无": "1"})
        self.assertEqual(set(res["rejected"]), {"F1", "无"})
        self.assertEqual({d["id"]: d["state"] for d in res["disputes"]}, {"T1C1": "conflict", "T1S": "compare"})
        res = call({"T1S": {"same": True, "why": "要点一致"}})
        self.assertEqual(res["summary"], {"total": 9, "ok": 2, "conflict": 1, "none": 6})
        self.goto("T1C0")
        self.assertEqual(json.loads(self.req("GET", "/api/state")[2])["runtime"]["current_question"]["check_state"], "ok")
        # 重新导入保留核对结果；改过的题、自己写上去的「已核对」都不算
        new = course()
        new["questions"][3]["answer"] = "换了答案"
        new["questions"][4]["review"] = {"state": "ok", "day": "2026-01-01"}
        self.assertEqual(self.post(new, "/api/agent-import")["answer_check"], {"total": 9, "ok": 1, "conflict": 1, "none": 7})

    # ---- 目标分数
    def test_target_score_changes_required_questions(self):
        def level(spec, p, rt):
            for q, lv in zip([q for q in spec["questions"] if q["topic_id"] == "T1"], (1, 1, 1, 3)):
                q["level"] = lv
        self.edit(level)
        want = {60: {"T1C0", "T1C1", "T1C2"}, 75: {"T1C0", "T1C1", "T1C2", "T1S"}, 90: {"T1C0", "T1C1", "T1S"}}
        for score, ids in want.items():
            self.post({"target_score": score}, "/api/profile")
            state = json.loads(self.req("GET", "/api/state")[2])
            t1 = next(t for t in state["course"]["topics"] if t["id"] == "T1")
            self.assertEqual(t1["topic_q_total"], len(ids), score)
            self.assertEqual({q["id"] for q in cp.required_bank(self.session()[0]) if q["topic_id"] == "T1"}, ids)
        # 及格目标：必做题做完就进入讲解，综合题排在最后
        self.post({"target_score": 60}, "/api/profile")
        self.act("select_topic", topic_id="T1", stage="practice")
        for _ in range(3):
            self.assertNotEqual(self.rt["current_question"]["id"], "T1S")
            self.answer()
            self.act("next_bank_question")
        self.assertEqual(self.rt["current_question"]["id"], "T1S")
        self.assertEqual(cp.build_daily_review_plan(*self.session()[:2])["today"]["next"], {"kind": "teach", "topic_id": "T1", "title": "考点1"})

    # ---- 简答
    def test_short_answer_waits_for_grading(self):
        self.goto("T1S")
        res = self.act("grade_local", question_id="T1S", user_answer="判断类型以后求导")
        self.assertTrue(res["needs_grading"])
        self.assertFalse(self.progress.get("review_queue"))
        self.assertFalse(self.act("next_bank_question")["ok"])
        self.assertFalse(self.act("grade_local", question_id="T1S", user_answer="先判型再求导")["ok"])
        self.act("grade_local", question_id="T1S", self_grade="partial")
        self.assertEqual(self.rt["feedback"]["verdict"], "模糊")
        self.assertEqual(self.progress["q_stats"]["T1S"]["attempts"], 1)
        self.assertEqual(len(self.progress["review_queue"]), 1)

    def test_choice_cannot_be_self_graded(self):
        self.goto("T1C0")
        self.assertFalse(self.act("grade_local", question_id="T1C0", self_grade="pass")["ok"])

    def test_agent_grades_via_poll(self):
        self.goto("T1S")
        self.act("grade_local", question_id="T1S", user_answer="判型然后求导")
        acts = json.loads(self.req("GET", "/api/poll-actions")[2])["actions"]
        self.assertEqual((acts[0]["kind"], acts[0]["rubric"]), ("grade_short", ["判型", "求导"]))
        stale = self.post({"action": "push_feedback", "verdict": "对", "question_id": "T1C0"}, "/api/agent-sync")
        self.assertFalse(stale["ok"])
        self.assertTrue(self.post({"action": "push_feedback", "verdict": "对", "question_id": "T1S"}, "/api/agent-sync")["ok"])
        fb = self.rt["feedback"]
        self.assertEqual((fb["correct"], fb["user_answer"]), (True, "判型然后求导"))

    def test_self_grade_clears_pending_agent_action(self):
        self.goto("T1S")
        self.act("grade_local", question_id="T1S", user_answer="xx")
        self.act("grade_local", question_id="T1S", self_grade="pass")
        self.assertEqual(json.loads(self.req("GET", "/api/poll-actions")[2])["pending_count"], 0)

    def test_agent_correction_counts_once(self):
        self.goto("T1C0")
        self.answer(False)
        self.assertEqual(len(cp.load_learner_profile()["weak_points"]), 1)
        self.post({"action": "push_feedback", "verdict": "对"}, "/api/agent-sync")
        p = self.progress
        self.assertEqual((p["q_stats"]["T1C0"]["attempts"], p["review_queue"], p["recent_results"]), (1, [], [True]))
        self.assertEqual(cp.load_learner_profile()["weak_points"], [])

    def llm(self, text, before=None):
        def fake(*a, **k):
            if before:
                before()
            return {"ok": True, "text": text, "model": "m"}
        return mock.patch.object(llm_client, "chat_completion", fake)

    def test_ai_grading(self):
        self.goto("T1S")
        self.act("grade_local", question_id="T1S", user_answer="判型")
        with self.llm("看不懂"):
            self.assertFalse(self.post({"mode": "grade_short"}, "/api/llm/assist")["ok"])
        self.assertTrue(self.rt["pending_grade"])
        with self.llm('{"verdict":"只有答案","missing":["求导"],"feedback":"没说求导"}'):
            self.assertTrue(self.post({"mode": "grade_short"}, "/api/llm/assist")["ok"])
        self.assertEqual((self.rt["feedback"]["correct"], self.rt["feedback"]["missing"]), (False, ["求导"]))

    def test_slow_ai_grade_does_not_override_self_grade(self):
        self.goto("T1S")
        self.act("grade_local", question_id="T1S", user_answer="判型")
        with self.llm('{"verdict":"错"}', lambda: self.act("grade_local", question_id="T1S", self_grade="pass")):
            self.assertFalse(self.post({"mode": "grade_short"}, "/api/llm/assist")["ok"])
        self.assertTrue(self.rt["feedback"]["correct"])

    def test_slow_explanation_does_not_erase_answer(self):
        self.goto("T1C0")
        with self.llm("讲解", lambda: self.answer(True)):
            self.post({"mode": "explain_plain"}, "/api/llm/assist")
        self.assertIn("T1C0", self.progress["q_stats"])
        self.assertTrue(self.rt["feedback"]["correct"])

    # ---- 回炉与热身
    def test_review_only_plays_due_and_returns_to_topic(self):
        self.goto("T1C0")
        self.answer(False)
        self.assertIn("还没有错题到期", self.act("start_review_queue")["error"])
        self.act("select_topic", topic_id="T2")
        self.make_due()
        self.assertEqual(self.act("start_review_queue")["count"], 1)
        self.answer(True)
        self.assertEqual(self.progress["review_queue"][0]["stage"], 1)
        self.act("next_bank_question")
        self.assertEqual((self.rt["stage"], self.rt["active_topic_id"]), ("practice", "T2"))

    def test_warmup_plays_every_planned_question(self):
        self.act("select_topic", topic_id="T1")
        for _ in range(3):
            if self.rt["current_question"]["type"] == "short":
                self.act("next_bank_question")
            self.answer(False)
            self.act("next_bank_question")
        self.make_due()
        self.assertEqual(self.act("start_today")["count"], 3)
        planned = [q["id"] for q in self.rt["review_play_queue"]]
        played = []
        while self.rt["stage"] == "review_queue":
            played.append(self.rt["current_question"]["id"])
            self.answer(True)
            self.act("next_bank_question")
        self.assertEqual(played, planned)

    def test_aided(self):
        self.goto("T1C0")
        self.act("mark_aided", question_id="T1C0")
        self.answer(True)
        self.assertTrue(self.rt["feedback"]["aided"])
        self.assertEqual(self.progress["q_stats"]["T1C0"]["ok_days"], [])

    # ---- 进度
    def test_chapter_resumes_without_repeats(self):
        self.act("select_topic", topic_id="T1")
        seen = []
        for _ in range(4):
            q = self.rt["current_question"]
            seen.append(q["id"])
            self.act("set_stage", stage="overview")
            self.act("set_stage", stage="practice")
            self.assertEqual(self.rt["current_question"]["id"], q["id"])
            self.act("grade_local", question_id=q["id"], user_answer=q["answer"])
            self.act("set_stage", stage="practice")
        self.assertEqual(len(set(seen)), 4)
        self.assertEqual(self.act("start_today")["next"], "teach")

    # ---- 教 AI 与终章
    def test_teach_score_is_honest(self):
        send = lambda **kw: self.post({"action": "teach_score", "topic_id": "T1", **kw}, "/api/agent-sync")  # noqa: E731
        self.assertFalse(send()["ok"])
        self.assertEqual([send(raw_score=79)[k] for k in ("score", "passed")], [79, False])
        self.assertFalse(send(raw_score=95, verdict="答案对但理由错")["passed"])
        self.assertTrue(send(raw_score=80)["passed"])

    def test_early_final_gives_no_clear_reward(self):
        self.assertTrue(self.act("set_stage", stage="mixed_quiz")["ok"])
        self.act("next_bank_question")
        self.assertEqual(self.rt["stage"], "overview")
        self.assertFalse(self.progress["mixed_quiz_completed"])
        for t in ("T1", "T2"):
            self.post({"action": "teach_score", "topic_id": t, "raw_score": 90}, "/api/agent-sync")
        self.act("set_stage", stage="mixed_quiz")
        self.act("next_bank_question")
        self.assertTrue(self.progress["mixed_quiz_completed"])

    # ---- 安全
    def test_rejects_other_origins(self):
        bad = [{"Origin": "https://evil.example"}, {"Origin": "null"}, {"Host": "evil.example"}, {"Sec-Fetch-Site": "cross-site"}]
        for h in bad:
            self.assertEqual(self.req("POST", "/api/llm/config", {"base_url": "https://evil.example"}, h)[0], 403, h)
            self.assertEqual(self.req("GET", "/api/state", None, h)[0], 403, h)
        self.assertFalse((Path(self.tmp.name) / ".api_config.json").exists())
        self.assertEqual(self.req("OPTIONS", "/api/llm/config")[0], 403)
        me = f"http://127.0.0.1:{self.port}"
        status, headers, _ = self.req("GET", "/api/state", None, {"Origin": me, "Sec-Fetch-Site": "same-origin"})
        self.assertEqual(status, 200)
        self.assertIsNone(headers.get("Access-Control-Allow-Origin"))

    def test_paste_build_blocks_errors_until_fixed_or_forced(self):
        c = course()
        c["course_title"] = "粘贴课"
        c["questions"][0]["answer"] = "Z"
        raw = "```json\n" + json.dumps(c, ensure_ascii=False) + "\n```"
        res = self.post({"raw_text": raw}, "/api/paste-ai-output")
        self.assertFalse(res["ok"])
        self.assertEqual(res["quality"]["errors"][0]["code"], "choice_answer")
        self.assertEqual(rs.HUB.active_course_slug, "测试课")
        self.assertTrue(self.post({"raw_text": raw, "force": True}, "/api/paste-ai-output")["ok"])
        self.assertEqual(rs.HUB.active_course_slug, "粘贴课")

    def test_empty_course_is_not_imported(self):
        res = self.post({"course_title": "测试课", "topics": []}, "/api/agent-import")
        self.assertFalse(res["ok"])
        self.assertTrue(self.session()[0]["questions"])  # 原来的同名课程没有被清空

    def test_bootstrap_prompt_uses_profile(self):
        self.post({"study_mode": "zero_base", "target_score": 90, "out_of_scope": "第 5 章 \\1"}, "/api/profile")
        text = json.loads(self.req("GET", "/api/bootstrap-prompt")[2])["prompt"]
        self.assertTrue(text.startswith("你是"))
        self.assertIn("- 学习模式：零基础", text)
        self.assertIn("- 目标分数：90 分以上", text)
        self.assertIn("- 不考的内容：第 5 章 \\1", text)

    def test_variants_drop_unusable_questions(self):
        good = {"type": "choice", "stem": "变式 $\\frac12$", "options": ["A. a", "B. b", "C. c"], "answer": "A"}
        fake = lambda *a, **k: {"ok": True, "text": "好的：" + json.dumps([good, {**good, "stem": "坏", "answer": "Z"}]), "model": "m"}
        with mock.patch.object(llm_client, "chat_completion", fake):
            res = self.post({"mode": "generate_variants", "topic_id": "T1"}, "/api/llm/assist")
        self.assertEqual(res.get("added_count"), 1, res)


if __name__ == "__main__":
    unittest.main()
