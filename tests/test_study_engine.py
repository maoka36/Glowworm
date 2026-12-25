# -*- coding: utf-8 -*-
import sys
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import core_pack as cp  # noqa: E402
import study_engine as se  # noqa: E402

NOW = datetime(2026, 6, 1, 9, 0).timestamp()
MIN, DAY = 60, 86400
Q = {"id": "Q1", "topic_id": "T1", "stem": "s", "answer": "a"}


def fresh():
    return {"topics": {"T1": {"answered_qids": []}}}


class Levels(unittest.TestCase):
    def test_required_questions(self):
        qs = [{"id": f"{n}{i}", "topic_id": "T", "level": n} for n in (1, 2, 3) for i in range(4)]
        qs += [{"id": "old", "topic_id": "T"}, {"id": "teacher", "topic_id": "T", "level": 3, "source": {"from": "原题"}}]
        def ids(t):
            return [q["id"] for q in se.required_questions(qs, t)]
        self.assertEqual(len(ids(75)), 14)
        self.assertEqual([i for i in ids(60) if i[0] == "3"], [])
        self.assertEqual([i for i in ids(90) if i[0] == "1"], ["10", "11"])
        for t in (60, 75, 90, None):
            self.assertLessEqual({"old", "teacher"}, set(ids(t)))

    def test_easier_first_and_placement_follows_target(self):
        qs = [{"id": f"{n}{k}", "topic_id": "T", "type": k, "level": n} for n in (3, 2, 1) for k in ("fill", "pattern")]
        self.assertEqual(se.pick_next({}, qs, set())["level"], 1)
        level = lambda t: {i[0] for i in se.placement_picks(qs, {}, t)}
        self.assertEqual((level(60), level(75), level(90)), ({"2"}, {"2"}, {"3"}))


class ReviewQueue(unittest.TestCase):
    def step(self, p, ok, now, **kw):
        return se.record_attempt(p, Q, "t", ok, now=now, **kw)["outcome"]

    def test_only_due_answers_advance(self):
        p = fresh()
        self.assertEqual(self.step(p, False, NOW), "added")
        for _ in range(3):
            self.assertEqual(self.step(p, True, NOW + 60), "held")
        self.assertEqual(p["review_queue"][0]["stage"], 0)
        t = NOW + 11 * MIN
        self.assertEqual(self.step(p, True, t), "advanced")
        self.assertEqual(self.step(p, True, t + 2 * MIN), "held")
        t += DAY + 1
        self.assertEqual(self.step(p, True, t), "advanced")
        self.assertEqual(self.step(p, True, t + 3 * DAY + 1), "graduated")
        self.assertEqual(p["review_queue"], [])

    def test_aided_answer_does_not_advance_and_wrong_resets(self):
        p = fresh()
        self.step(p, False, NOW)
        self.assertEqual(self.step(p, True, NOW + 11 * MIN, aided=True), "held")
        self.assertEqual(self.step(p, True, NOW + 22 * MIN), "advanced")
        self.assertEqual(self.step(p, False, NOW + 30 * MIN), "reset")
        self.assertEqual((p["review_queue"][0]["stage"], p["review_queue"][0]["wrong_count"]), (0, 2))

    def test_exam_date_compresses_existing_schedule(self):
        p = fresh()
        self.step(p, False, NOW)
        self.step(p, True, NOW + 11 * MIN)
        spec = {"questions": [Q]}
        later = NOW + 6 * 3600
        self.assertEqual(se.build_due_reviews(p, spec, "", later)["due_count"], 0)
        self.assertEqual(se.build_due_reviews(p, spec, "2026-06-02", later)["due_count"], 1)

    def test_review_never_scheduled_past_exam_eve(self):
        item = {"stage": 2, "scheduled_ts": NOW}
        self.assertLessEqual(se.due_at(item, "2026-06-09", NOW), datetime(2026, 6, 8, 20).timestamp())
        self.assertLessEqual(se.due_at({"stage": 1, "scheduled_ts": NOW + 9 * 3600}, "2026-06-02", NOW), datetime(2026, 6, 2).timestamp())

    def test_intervals(self):
        self.assertEqual(se.intervals_for("", NOW), se.DEFAULT_INTERVALS_MIN)
        self.assertEqual(se.intervals_for("2026-05-01", NOW), se.DEFAULT_INTERVALS_MIN)
        self.assertEqual(len(se.intervals_for("2026-07-01", NOW)), 4)
        self.assertEqual(se.intervals_for("2026-06-01", NOW)[-1], 180)

    def test_legacy_item_without_scheduled_ts(self):
        p = {"review_queue": [{"qid": "Q1", "stage": 1, "interval_min": 1440, "next_due_ts": NOW - 5}]}
        self.assertEqual(se.build_due_reviews(p, {"questions": [Q]}, "", NOW)["due_count"], 1)

    def test_undo_restores_everything(self):
        p = fresh()
        self.step(p, True, NOW - DAY)
        import copy
        before = copy.deepcopy(p)
        se.undo_attempt(p, se.record_attempt(p, Q, "t", False, "x", now=NOW)["undo"])
        self.assertEqual(p["q_stats"], before["q_stats"])
        self.assertEqual(p["topics"], before["topics"])
        self.assertEqual(p["review_queue"], [])


class Selection(unittest.TestCase):
    def test_unseen_before_done_and_skips_do_not_ping_pong(self):
        qs = [{"id": f"Q{i}", "topic_id": "T1"} for i in range(1, 5)]
        p = fresh()
        se.record_attempt(p, qs[0], "t", True, now=NOW)
        self.assertEqual(se.pick_next(p, qs, set())["id"], "Q2")
        self.assertEqual(se.pick_next(p, qs, {"Q1"}, "Q3")["id"], "Q1")
        seen, cur, skipped = [], "Q2", []
        for _ in range(2):
            skipped.append(cur)
            cur = se.pick_next(p, qs, set(), cur, skipped)["id"]
            seen.append(cur)
        self.assertEqual(seen, ["Q3", "Q4"])

    def test_aided_correct_comes_back_before_solid(self):
        qs = [{"id": "Q1", "topic_id": "T1"}, {"id": "Q2", "topic_id": "T1"}]
        p = fresh()
        se.record_attempt(p, qs[0], "t", True, now=NOW)
        se.record_attempt(p, qs[1], "t", True, aided=True, now=NOW)
        self.assertEqual(se.pick_next(p, qs, set())["id"], "Q2")


class MasteryAndPlan(unittest.TestCase):
    def setUp(self):
        self.topic = {"id": "T1", "title": "极限"}
        self.qs = [{"id": f"Q{i}", "topic_id": "T1"} for i in range(1, 4)]

    def level(self, p, now):
        return se.topic_mastery(p, self.topic, self.qs, set(), "", now)["level"]

    def test_same_day_success_is_not_solid(self):
        p = fresh()
        self.assertEqual(self.level(p, NOW), "new")
        for q in self.qs:
            se.record_attempt(p, q, "t", True, now=NOW)
        p["topics"]["T1"]["teach_ai_passed"] = True
        self.assertEqual(self.level(p, NOW), "familiar")
        for q in self.qs[:2]:
            se.record_attempt(p, q, "t", True, now=NOW + DAY)
        self.assertEqual(self.level(p, NOW + DAY), "solid")
        self.assertEqual(self.level(p, NOW + 10 * DAY), "fading")

    def test_aided_only_is_still_learning(self):
        p = fresh()
        for q in self.qs:
            se.record_attempt(p, q, "t", True, aided=True, now=NOW)
        self.assertEqual(self.level(p, NOW), "learning")

    def test_daily_target_is_stable_during_the_day(self):
        p = fresh()
        plan = lambda: se.today_tasks(p, [self.topic], self.qs, 0, "2026-06-03", NOW)  # noqa: E731
        self.assertEqual((plan()["new_target"], plan()["done"]), (2, False))
        for q in self.qs[:2]:
            se.record_attempt(p, q, "t", True, now=NOW)
        self.assertEqual((plan()["new_target"], plan()["new_done"], plan()["done"]), (2, 2, True))

    def test_next_step(self):
        p = fresh()
        self.assertEqual(se.next_step(p, [self.topic], self.qs)["kind"], "practice")
        p["topics"]["T1"]["answered_qids"] = ["Q1", "Q2", "Q3"]
        self.assertEqual(se.next_step(p, [self.topic], self.qs)["kind"], "teach")
        p["topics"]["T1"]["teach_ai_passed"] = True
        self.assertEqual(se.next_step(p, [self.topic], self.qs)["kind"], "final")


class Questions(unittest.TestCase):
    def test_shuffle_keeps_answer_and_option_notes_together(self):
        moved = 0
        for i in range(12):
            q = cp.normalize_question({
                "id": f"Q{i}", "type": "mcq", "stem": "x", "options": ["A. aa", "B. bb", "C. cc", "D. dd"], "answer": "B",
                "option_notes": {"A": "note-aa", "C": "note-cc"}})
            body = {o[0]: o[3:] for o in q["options"]}
            self.assertEqual(body[q["answer"]], "bb")
            self.assertEqual({body[k]: v for k, v in q["option_notes"].items()}, {"aa": "note-aa", "cc": "note-cc"})
            moved += q["answer"] != "B"
        self.assertGreater(moved, 0)

    def test_no_shuffle_when_explanation_names_letters(self):
        for text in ("B 项漏了条件", "故选B。", "C 错在符号", "A：混淆概念"):
            q = cp.normalize_question({"id": "Q3", "type": "choice", "stem": "x", "options": ["A. a", "B. b", "C. c"], "answer": "B", "explanation": text})
            self.assertEqual(q["options"], ["A. a", "B. b", "C. c"], text)
        self.assertFalse(se.refers_to_option_letters({"explanation": "$F=ma$，ATP 合成"}))

    def test_wrong_reason_prefers_option_note(self):
        q = {"options": ["A. a"], "answer": "B", "option_notes": {"A": "把等价无穷小用在了加减里"}}
        self.assertEqual(se.wrong_reason(q, "a", "A"), "把等价无穷小用在了加减里")
        self.assertIn("你选了 C", se.wrong_reason(q, "c", "C"))

    def test_score(self):
        self.assertEqual([se.score_or_none(x) for x in (None, "", "abc", 101, -1, True, "88", 59.6)], [None] * 6 + [88, 60])


if __name__ == "__main__":
    unittest.main()
