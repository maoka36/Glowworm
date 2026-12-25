#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Ultra-fast Thin CLI Client -> 127.0.0.1:18765 (Zero proxy delay, zero path args).
"""

from __future__ import annotations

import argparse
import http.client
import json
import subprocess
import sys
from pathlib import Path

import launcher

HOST = launcher.FIXED_HOST
PORT = launcher.FIXED_PORT
SCRIPT_DIR = Path(__file__).resolve().parent


def ensure_up() -> None:
    owner = launcher.port_owner()
    if owner in ("free", "outdated"):
        subprocess.run([sys.executable, str(SCRIPT_DIR / "launcher.py"), "--server-only"], stdout=subprocess.DEVNULL, check=False)
        owner = launcher.port_owner()
    if owner != "ours":
        error = launcher.PORT_BUSY if owner in ("other", "outdated") else "本地服务没有启动成功，请运行 python3 scripts/review_server.py 查看报错"
        sys.stdout.write(json.dumps({"ok": False, "error": error}, ensure_ascii=False) + "\n")
        raise SystemExit(1)


def call_api(method: str, path: str, payload: dict | None = None) -> dict:
    ensure_up()
    c = http.client.HTTPConnection(HOST, PORT, timeout=20.0)
    body = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8") if method == "POST" else None
    headers = {"Content-Type": "application/json; charset=utf-8"} if method == "POST" else {}
    c.request(method, path, body=body, headers=headers)
    resp = c.getresponse()
    raw = resp.read().decode("utf-8")
    c.close()
    return json.loads(raw) if raw else {}


def load_and_check(files: list) -> tuple:
    """读取并合并一个或多个 JSON，返回 (课程, 质检结果)；不需要启动服务。"""
    import pack_quality

    parts = []
    for name in files:
        try:
            part = json.loads(Path(name).expanduser().read_text(encoding="utf-8-sig"))
        except (OSError, ValueError) as exc:
            issue = {"code": "json_invalid", "message": f"无法读取：{exc}", "count": 1, "where": [str(name)]}
            return {}, {"ok": False, "errors": [issue], "warnings": []}
        if not isinstance(part, dict):
            issue = {"code": "not_object", "message": "最外层必须是一个 JSON 对象", "count": 1, "where": [str(name)]}
            return {}, {"ok": False, "errors": [issue], "warnings": []}
        parts.append(part)
    data = parts[0] if len(parts) == 1 else pack_quality.merge_packs(parts)
    return data, pack_quality.check_pack(data)


def main() -> int:
    for stream_name in ("stdin", "stdout", "stderr"):
        stream = getattr(sys, stream_name, None)
        if stream is not None and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass

    p = argparse.ArgumentParser(description="Final Exam Review Fast CLI")
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("status")
    sub.add_parser("poll")
    sub.add_parser("continue")
    sub.add_parser("share")
    sub.add_parser("export-quiz")
    sub.add_parser("export-mindmap")
    s_ho = sub.add_parser("export-handout")
    s_ho.add_argument("--layout", default="compact", choices=["compact", "spacious"])
    s_pf = sub.add_parser("profile")
    s_pf.add_argument("--target-score", type=int, choices=(60, 75, 90), help="改目标分数，必做题随之调整")
    sub.add_parser("time-state")
    sub.add_parser("warmup")
    sub.add_parser("today")
    sub.add_parser("open-folder")
    sub.add_parser("unload")
    s_um = sub.add_parser("update-manifest")
    s_um.add_argument("--offline", action="store_true", help="直接读取本地 UPDATE_MANIFEST.json 而不拉起服务")

    s_gen = sub.add_parser("generate")
    s_gen.add_argument("--start", action="store_true")
    s_gen.add_argument("--done", action="store_true")
    s_gen.add_argument("--percent", type=int, default=None)
    s_gen.add_argument("--status", default="")
    s_gen.add_argument("--cells", type=int, default=None)

    s_imp = sub.add_parser("import")
    s_imp.add_argument("json_file", nargs="+", help="一个完整 JSON，或按顺序给出分段生成的多个 JSON")
    s_imp.add_argument("--force", action="store_true", help="质检有错误时仍然导入")
    s_chk = sub.add_parser("check")
    s_chk.add_argument("json_file", nargs="+")
    s_pack = sub.add_parser("import-pack")
    s_pack.add_argument("pack_file")

    s_vf = sub.add_parser("verify", help="核对答案：不带文件时给出待核对的题（不含答案），带文件时提交重做的答案")
    s_vf.add_argument("json_file", nargs="?", default="")

    s_q = sub.add_parser("question")
    s_q.add_argument("json_file")

    s_fb = sub.add_parser("feedback")
    s_fb.add_argument("--correct", default="true")
    s_fb.add_argument("--verdict", default="")
    s_fb.add_argument("--answer", default="")
    s_fb.add_argument("--error", default="")
    s_fb.add_argument("--tip", default="")
    s_fb.add_argument("--question-id", default="", help="poll 返回的 question_id；用户已换题时拒绝写入")

    s_tt = sub.add_parser("teach")
    s_tt.add_argument("--topic-id", default="")
    s_tt.add_argument("--role", default="ai", choices=["ai", "user"])
    s_tt.add_argument("--text", required=True)
    s_tt.add_argument("--reset", action="store_true")

    s_sc = sub.add_parser("score")
    s_sc.add_argument("--topic-id", default="")
    s_sc.add_argument("--score", type=int, required=True)
    s_sc.add_argument("--feedback", required=True)
    s_sc.add_argument("--summary", default="")

    s_uc = sub.add_parser("unlock-cards")
    s_uc.add_argument("--bonus", default="")

    args = p.parse_args()

    if args.cmd == "status":
        out = call_api("GET", "/api/state")
    elif args.cmd == "poll":
        out = call_api("GET", "/api/poll-actions")
    elif args.cmd == "generate":
        payload = {"start": bool(args.start), "done": bool(args.done)}
        if args.percent is not None:
            payload["percent"] = args.percent
        if args.status:
            payload["status"] = args.status
        if args.cells is not None:
            payload["cells"] = args.cells
        if not args.done:
            payload["active"] = True
        out = call_api("POST", "/api/generation", payload)
    elif args.cmd == "continue":
        state = call_api("GET", "/api/state")
        slug = state.get("previous_course_slug") or state.get("course_slug") or ""
        if not slug and state.get("courses"):
            slug = (state["courses"][0] or {}).get("slug") or ""
        if slug:
            sw = call_api("POST", "/api/switch-course", {"course_slug": slug})
            ts = call_api("GET", "/api/time-state")
            out = {**sw, "time_state": ts.get("time_state"), "resume": ts.get("resume"), "daily_review_plan": ts.get("daily_review_plan")}
        else:
            out = {"ok": False, "error": "没有可继续的课程"}
    elif args.cmd == "check":
        _, out = load_and_check(args.json_file)
    elif args.cmd == "import":
        if Path(args.json_file[0]).suffix.lower() == ".json":
            data, quality = load_and_check(args.json_file)
            if quality["errors"] and not args.force:
                out = {"ok": False, "error": "质检未通过，没有导入。请按 errors 修改后重试", **{k: quality[k] for k in ("errors", "warnings")}}
            else:
                out = call_api("POST", "/api/agent-import", data)
        else:
            out = call_api("POST", "/api/import-pack", {"path": str(Path(args.json_file[0]).expanduser().resolve())})
    elif args.cmd == "import-pack":
        out = call_api("POST", "/api/import-pack", {"path": str(Path(args.pack_file).expanduser().resolve())})
    elif args.cmd == "share":
        out = call_api("POST", "/api/export-share", {})
    elif args.cmd == "export-quiz":
        out = call_api("POST", "/api/export-portable-quiz", {})
    elif args.cmd == "export-mindmap":
        out = call_api("POST", "/api/export-mindmap-svg", {})
    elif args.cmd == "export-handout":
        out = call_api("POST", "/api/export-handout", {"layout": args.layout})
    elif args.cmd == "profile":
        out = call_api("POST", "/api/profile", {"target_score": args.target_score}) if args.target_score else call_api("GET", "/api/profile")
    elif args.cmd == "time-state":
        out = call_api("GET", "/api/time-state")
    elif args.cmd == "warmup":
        out = call_api("POST", "/api/local-interact", {"type": "start_daily_warmup"})
    elif args.cmd == "today":
        out = call_api("POST", "/api/local-interact", {"type": "start_today"})
    elif args.cmd == "open-folder":
        out = call_api("POST", "/api/open-course-folder", {})
    elif args.cmd == "unload":
        out = call_api("POST", "/api/unload-course", {})
    elif args.cmd == "update-manifest":
        if args.offline:
            mf = SCRIPT_DIR.parent / "UPDATE_MANIFEST.json"
            out = json.loads(mf.read_text(encoding="utf-8")) if mf.is_file() else {"ok": False, "error": "UPDATE_MANIFEST.json not found"}
        else:
            out = call_api("GET", "/api/update-manifest")
    elif args.cmd == "verify":
        answers = json.loads(Path(args.json_file).read_text(encoding="utf-8")) if args.json_file else None
        out = call_api("POST", "/api/answer-check", {"answers": answers})
    elif args.cmd == "question":
        data = json.loads(Path(args.json_file).read_text(encoding="utf-8"))
        out = call_api("POST", "/api/agent-sync", {"action": "push_question", "question": data})
    elif args.cmd == "feedback":
        out = call_api("POST", "/api/agent-sync", {
            "action": "push_feedback",
            "correct": str(args.correct).lower() in ("true", "1", "yes"),
            "verdict": args.verdict,
            "user_answer": args.answer,
            "error_spot": args.error,
            "encouragement": args.tip,
            "question_id": args.question_id,
        })
    elif args.cmd == "teach":
        out = call_api("POST", "/api/agent-sync", {
            "action": "teach_turn",
            "topic_id": args.topic_id,
            "role": args.role,
            "text": args.text,
            "reset": args.reset,
        })
    elif args.cmd == "score":
        out = call_api("POST", "/api/agent-sync", {
            "action": "teach_score",
            "topic_id": args.topic_id,
            "raw_score": args.score,
            "feedback": args.feedback,
            "user_summary": args.summary,
        })
    else:
        out = call_api("POST", "/api/agent-sync", {"action": "unlock_cards", "bonus_topics": args.bonus})

    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
