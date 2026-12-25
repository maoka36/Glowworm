# -*- coding: utf-8 -*-
"""用本机假接口验证三种协议；不联网，不需要真实 Key。"""
import json
import os
import stat
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import llm_client as lc  # noqa: E402


class Fake(BaseHTTPRequestHandler):
    seen: list = []
    reply = staticmethod(lambda path, body: (200, {}))

    def log_message(self, *a):
        pass

    def _go(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n)) if n else None
        Fake.seen.append((self.path, {k.lower(): v for k, v in self.headers.items()}, body))
        code, data = Fake.reply(self.path, body)
        raw = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    do_GET = do_POST = _go


class Client(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        Fake.seen = []
        lc._NO_TEMPERATURE.clear()

    def config(self, provider, **kw):
        return lc.save_config(self.dir, {"provider": provider, "base_url": self.url, "model": "m1", "api_key": "sk-test-123456", **kw})

    def ask(self):
        return lc.chat_completion(self.dir, [{"role": "user", "content": "hi"}], system="sys")

    def test_openai_retries_without_temperature_once_then_remembers(self):
        def reply(_path, body):
            if "temperature" in body:
                return 400, {"error": {"message": "Unsupported value: 'temperature'"}}
            return 200, {"choices": [{"message": {"content": "好"}}]}
        Fake.reply = staticmethod(reply)
        self.config("openai")
        self.assertEqual(self.ask()["text"], "好")
        self.assertEqual(self.ask()["text"], "好")
        self.assertEqual(len(Fake.seen), 3)
        path, headers, body = Fake.seen[-1]
        self.assertEqual((path, headers["authorization"]), ("/chat/completions", "Bearer sk-test-123456"))
        self.assertNotIn("max_tokens", body)

    def test_anthropic_skips_thinking_and_sends_no_temperature(self):
        Fake.reply = staticmethod(lambda *_: (200, {"content": [{"type": "thinking", "thinking": ""}, {"type": "text", "text": "ok"}], "stop_reason": "end_turn"}))
        self.config("anthropic")
        self.assertEqual(self.ask()["text"], "ok")
        path, headers, body = Fake.seen[0]
        self.assertEqual((path, headers["x-api-key"], body["system"]), ("/messages", "sk-test-123456", "sys"))
        self.assertNotIn("temperature", body)

    def test_gemini_key_stays_out_of_url(self):
        Fake.reply = staticmethod(lambda *_: (200, {"candidates": [{"content": {"parts": [{"text": "想", "thought": True}, {"text": "ok"}]}}]}))
        self.config("gemini")
        self.assertEqual(self.ask()["text"], "ok")
        path, headers, _ = Fake.seen[0]
        self.assertEqual((path, headers["x-goog-api-key"]), ("/models/m1:generateContent", "sk-test-123456"))

    def test_empty_reply_is_a_failure(self):
        self.config("anthropic")
        for reason, word in (("refusal", "拒绝"), ("max_tokens", "额度")):
            Fake.reply = staticmethod(lambda *_, r=reason: (200, {"content": [], "stop_reason": r}))
            res = lc.test_connection(self.dir)
            self.assertFalse(res["ok"])
            self.assertIn(word, res["error"])

    def test_errors_are_readable(self):
        self.config("openai")
        for code, data, word in ((401, {"error": {"message": "bad"}}, "Key"), (404, {"error": "no"}, "拉取可用模型"), (200, b"<html>", "Base URL"), (500, b"oops", "500")):
            Fake.reply = staticmethod(lambda *_, c=code, d=data: (c, d))
            res = self.ask()
            self.assertFalse(res["ok"])
            self.assertIn(word, res["error"])

    def test_list_models(self):
        Fake.reply = staticmethod(lambda *_: (200, {"data": [{"id": "m1"}, {"id": "text-embedding-3"}, {"id": "a2"}]}))
        self.config("openai")
        self.assertEqual(lc.list_models(self.dir), {"ok": True, "models": ["a2", "m1"], "current_available": True})
        Fake.reply = staticmethod(lambda *_: (200, {"models": [{"name": "models/g", "supportedGenerationMethods": ["generateContent"]}, {"name": "models/e", "supportedGenerationMethods": ["embedContent"]}]}))
        self.config("gemini")
        self.assertEqual(lc.list_models(self.dir)["models"], ["g"])

    def test_key_never_follows_to_another_vendor(self):
        self.config("openai")
        self.assertTrue(lc.save_config(self.dir, {"provider": "openai", "model": "m2"})["has_key"])
        cfg = lc.save_config(self.dir, {"provider": "deepseek", "base_url": "https://api.deepseek.com/v1", "model": "deepseek-flash", "api_key": ""})
        self.assertFalse(cfg["has_key"])
        self.assertFalse(cfg["ready"])

    def test_config_private_and_retired_model_flagged(self):
        cfg = self.config("deepseek", model="deepseek-chat")
        self.assertEqual(cfg["suggested_model"], "deepseek-flash")
        self.assertNotIn("sk-test-123456", json.dumps(cfg))
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(lc.config_path(self.dir).stat().st_mode), 0o600)

    def test_presets_do_not_offer_retired_models(self):
        for name, meta in lc.PROVIDERS.items():
            self.assertFalse(set(meta["models"]) & set(lc.RETIRED_MODELS), name)
        self.assertFalse(set(lc.RETIRED_MODELS.values()) & set(lc.RETIRED_MODELS))


if __name__ == "__main__":
    unittest.main()
