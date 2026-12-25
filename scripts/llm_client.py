#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Zero-Dependency Multi-Provider LLM Client for Glowworm (萤窗).
Supports OpenAI-compatible (DeepSeek, OpenAI, Qwen, Zhipu, Moonshot, SiliconFlow,
Volcengine/Doubao, OpenRouter, Ollama, Custom), Anthropic native, and Gemini native.
API credentials are stored ONLY locally in `<skill_dir>/.api_config.json` and
strictly excluded from course shares and skill exports.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# 预设只是起点：厂商经常下线旧模型，以小窗「拉取可用模型」返回的列表为准。
PROVIDERS: Dict[str, Dict[str, Any]] = {
    "deepseek": {
        "label": "DeepSeek",
        "protocol": "openai",
        "base_url": "https://api.deepseek.com/v1",
        "default_model": "deepseek-flash",
        "models": ["deepseek-flash", "deepseek-v4-pro"],
        "key_optional": False,
    },
    "openai": {
        "label": "OpenAI",
        "protocol": "openai",
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-5.4-mini",
        "models": ["gpt-5.4-mini", "gpt-5.4"],
        "key_optional": False,
    },
    "anthropic": {
        "label": "Claude (Anthropic)",
        "protocol": "anthropic",
        "base_url": "https://api.anthropic.com/v1",
        "default_model": "claude-sonnet-5-6",
        "models": ["claude-sonnet-5-6", "claude-opus-5-6", "claude-haiku-5-5"],
        "key_optional": False,
    },
    "gemini": {
        "label": "Google Gemini",
        "protocol": "gemini",
        "base_url": "https://generativelanguage.googleapis.com/v1beta",
        "default_model": "gemini-3.8-flash",
        "models": ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
        "key_optional": False,
    },
    "qwen": {
        "label": "通义千问 (DashScope)",
        "protocol": "openai",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "default_model": "qwen3.7-plus",
        "models": ["qwen3.7-plus", "qwen3.8-flash"],
        "key_optional": False,
    },
    "zhipu": {
        "label": "智谱 GLM",
        "protocol": "openai",
        "base_url": "https://open.bigmodel.cn/api/paas/v4",
        "default_model": "glm-4.7-flash",
        "models": ["glm-4.7-flash", "glm-5"],
        "key_optional": False,
    },
    "moonshot": {
        "label": "Moonshot (Kimi)",
        "protocol": "openai",
        "base_url": "https://api.moonshot.cn/v1",
        "default_model": "kimi-k3.2-flash",
        "models": ["kimi-k3.2-flash", "kimi-k3.1-pro", "kimi-k3"],
        "key_optional": False,
    },
    "siliconflow": {
        "label": "硅基流动 (SiliconFlow)",
        "protocol": "openai",
        "base_url": "https://api.siliconflow.cn/v1",
        "default_model": "",
        "models": [],
        "key_optional": False,
    },
    "volcengine": {
        "label": "火山方舟 (豆包)",
        "protocol": "openai",
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "default_model": "doubao-seed-2-0-lite-260428",
        "models": ["doubao-seed-2-0-lite-260428"],
        "key_optional": False,
    },
    "openrouter": {
        "label": "OpenRouter",
        "protocol": "openai",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "openrouter/auto",
        "models": ["openrouter/auto"],
        "key_optional": False,
    },
    "ollama": {
        "label": "本地 Ollama（免费离线）",
        "protocol": "openai",
        "base_url": "http://127.0.0.1:11434/v1",
        "default_model": "qwen2.5:7b",
        "models": ["qwen2.5:7b", "deepseek-r1:8b", "llama3.1:8b"],
        "key_optional": True,
    },
    "custom": {
        "label": "自定义 OpenAI 兼容接口",
        "protocol": "openai",
        "base_url": "",
        "default_model": "",
        "models": [],
        "key_optional": False,
    },
}

# 官方已公告停用（或已停止向新用户开放）的模型 → 建议替换
RETIRED_MODELS = {
    "deepseek-chat": "deepseek-flash",
    "deepseek-reasoner": "deepseek-flash",
    "claude-sonnet-4-20250514": "claude-sonnet-5-6",
    "claude-3-5-haiku-20241022": "claude-haiku-5-5",
    "gemini-2.0-flash": "gemini-3.8-flash",
    "gemini-2.5-flash": "gemini-3.8-flash",
    "gemini-2.5-pro": "gemini-3.8-flash",
    "moonshot-v1-8k": "kimi-k3.2-flash",
    "moonshot-v1-32k": "kimi-k3.2-flash",
    "doubao-1-5-pro-32k-250115": "doubao-seed-2-0-lite-260428",
}

# 思考型模型会先花掉一部分输出额度，给少了会只思考、没有正文
ANTHROPIC_MAX_TOKENS = 16000
DEFAULT_TIMEOUT = 120
# 记住「这个接口的这个模型不接受 temperature」，避免每次都先失败一次
_NO_TEMPERATURE: set = set()


def detect_provider_from_key(api_key: str) -> Optional[str]:
    k = str(api_key or "").strip()
    if not k:
        return None
    if k.startswith("sk-ant-"):
        return "anthropic"
    if k.startswith("AIza"):
        return "gemini"
    if k.startswith("sk-or-"):
        return "openrouter"
    if k.startswith("sk-proj-"):
        return "openai"
    return None


def mask_key(api_key: str) -> str:
    k = str(api_key or "").strip()
    if not k:
        return ""
    if len(k) <= 8:
        return k[:2] + "****"
    return f"{k[:4]}****{k[-4:]}"


def _host(base_url: Any) -> str:
    return urllib.parse.urlparse(str(base_url or "")).netloc.lower()


def config_path(skill_dir: Path) -> Path:
    return skill_dir / ".api_config.json"


def load_config(skill_dir: Path) -> Dict[str, Any]:
    p = config_path(skill_dir)
    base: Dict[str, Any] = {
        "enabled": False,
        "provider": "deepseek",
        "protocol": "openai",
        "base_url": PROVIDERS["deepseek"]["base_url"],
        "model": PROVIDERS["deepseek"]["default_model"],
        "api_key": "",
        "temperature": 0.4,
    }
    if p.is_file():
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                base.update(raw)
        except Exception:
            pass
    return base


def save_config(skill_dir: Path, patch: Dict[str, Any]) -> Dict[str, Any]:
    cur = load_config(skill_dir)
    old_host = _host(cur.get("base_url"))
    if patch.get("clear_key"):
        cur["api_key"] = ""
        cur["enabled"] = False
    else:
        for k in ("provider", "protocol", "base_url", "model", "enabled", "temperature"):
            if k in patch and patch[k] is not None:
                cur[k] = patch[k]
        if "api_key" in patch and isinstance(patch["api_key"], str) and patch["api_key"].strip():
            raw_key = patch["api_key"].strip()
            # Ignore masked echo back from frontend
            if "****" not in raw_key:
                cur["api_key"] = raw_key
                auto = detect_provider_from_key(raw_key)
                if auto and patch.get("auto_detect"):
                    cur["provider"] = auto
                    cur["protocol"] = PROVIDERS[auto]["protocol"]
                    if not patch.get("base_url"):
                        cur["base_url"] = PROVIDERS[auto]["base_url"]
                    if not patch.get("model"):
                        cur["model"] = PROVIDERS[auto]["default_model"]

    prov = str(cur.get("provider") or "deepseek")
    meta = PROVIDERS.get(prov, PROVIDERS["custom"])
    cur["protocol"] = str(patch.get("protocol") or meta["protocol"])
    if not str(cur.get("base_url") or "").strip():
        cur["base_url"] = meta["base_url"]
    if not str(cur.get("model") or "").strip():
        cur["model"] = meta["default_model"]
    # 换了厂商却没填新 Key 时，丢掉旧 Key，不把它发给另一家
    new_key = str(patch.get("api_key") or "").strip()
    if _host(cur.get("base_url")) != old_host and (not new_key or "****" in new_key):
        cur["api_key"] = ""
    cur["enabled"] = bool(cur.get("api_key") or meta.get("key_optional")) and bool(cur.get("base_url")) and bool(cur.get("model"))

    p = config_path(skill_dir)
    p.touch(mode=0o600, exist_ok=True)
    try:
        os.chmod(p, 0o600)
    except OSError:
        pass
    p.write_text(json.dumps(cur, ensure_ascii=False, indent=2), encoding="utf-8")
    return public_config(skill_dir)


def public_config(skill_dir: Path) -> Dict[str, Any]:
    cfg = load_config(skill_dir)
    prov = str(cfg.get("provider") or "deepseek")
    meta = PROVIDERS.get(prov, PROVIDERS["custom"])
    has_key = bool(cfg.get("api_key"))
    ready = bool(cfg.get("enabled")) and (has_key or bool(meta.get("key_optional"))) and bool(cfg.get("base_url")) and bool(cfg.get("model"))
    return {
        "ready": ready,
        "enabled": bool(cfg.get("enabled")),
        "provider": prov,
        "protocol": cfg.get("protocol") or meta["protocol"],
        "base_url": cfg.get("base_url") or "",
        "model": cfg.get("model") or "",
        "has_key": has_key,
        "api_key_masked": mask_key(cfg.get("api_key", "")),
        "temperature": float(cfg.get("temperature", 0.4)),
        "suggested_model": RETIRED_MODELS.get(str(cfg.get("model") or ""), ""),
        "providers": PROVIDERS,
    }


def _http_json(
    url: str, headers: Dict[str, str], payload: Optional[Dict[str, Any]] = None, timeout: int = DEFAULT_TIMEOUT,
) -> Tuple[int, Dict[str, Any]]:
    """有 payload 发 POST，否则发 GET。失败时返回 {"_http_error": 说明}。"""
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    try:
        req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", **headers})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw) if raw else {}
            return resp.status, parsed if isinstance(parsed, dict) else {"data": parsed}
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")
        except OSError:
            pass
        msg = ""
        try:
            parsed = json.loads(body)
            err = parsed.get("error") if isinstance(parsed, dict) else None
            msg = err.get("message") if isinstance(err, dict) else (err or parsed.get("message"))
        except (ValueError, AttributeError):
            pass
        return e.code, {"_http_error": str(msg or body[:240] or e)}
    except json.JSONDecodeError:
        return 0, {"_http_error": "返回的不是 JSON，请检查 Base URL 是否填对"}
    except (TimeoutError, urllib.error.URLError) as e:
        if isinstance(e, TimeoutError) or isinstance(getattr(e, "reason", None), TimeoutError):
            return 0, {"_http_error": f"等待超过 {timeout} 秒，请换更快的模型，或检查网络与代理"}
        return 0, {"_http_error": f"网络无法连接目标接口：{e.reason}"}
    except Exception as e:
        return 0, {"_http_error": str(e)}


def _explain_error(code: int, detail: str) -> str:
    tip = {
        401: "API Key 无效或填错了厂商",
        402: "账户余额不足",
        403: "这个 Key 没有权限使用该模型",
        404: "模型名或 Base URL 不对，可点「拉取可用模型」重新选择",
        429: "请求太频繁或额度用完，稍后再试",
    }.get(code, "")
    return f"{tip}（{code}：{detail}）" if tip else (f"接口返回 {code}：{detail}" if code else detail)


def _connection(skill_dir: Path) -> Dict[str, Any]:
    cfg = load_config(skill_dir)
    prov = str(cfg.get("provider") or "deepseek")
    meta = PROVIDERS.get(prov, PROVIDERS["custom"])
    key = str(cfg.get("api_key") or "").strip()
    protocol = str(cfg.get("protocol") or meta["protocol"]).strip().lower()
    if protocol == "anthropic":
        headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}
    elif protocol == "gemini":
        headers = {"x-goog-api-key": key}
    else:
        headers = {"Authorization": f"Bearer {key}"} if key else {}
    return {
        "provider": prov, "protocol": protocol, "headers": headers,
        "base_url": str(cfg.get("base_url") or meta["base_url"]).strip().rstrip("/"),
        "model": str(cfg.get("model") or meta["default_model"]).strip(),
        "temperature": float(cfg.get("temperature", 0.4)),
        "missing_key": not key and not meta.get("key_optional"),
    }


def _build_request(conn: Dict[str, Any], messages: List[Dict[str, str]], system: str, temperature: float) -> Tuple[str, Dict[str, Any]]:
    model, base_url = conn["model"], conn["base_url"]
    if conn["protocol"] == "anthropic":
        # 新一代 Claude 不接受 temperature，且默认会先思考，所以不传温度、输出额度给足
        payload: Dict[str, Any] = {
            "model": model,
            "max_tokens": ANTHROPIC_MAX_TOKENS,
            "messages": [{"role": m["role"], "content": m["content"]} for m in messages if m.get("role") in ("user", "assistant")],
        }
        if system:
            payload["system"] = system
        return f"{base_url}/messages", payload
    if conn["protocol"] == "gemini":
        payload = {
            "contents": [
                {"role": "model" if m.get("role") == "assistant" else "user", "parts": [{"text": str(m.get("content") or "")}]}
                for m in messages
            ],
            "generationConfig": {"temperature": temperature},
        }
        if system:
            payload["systemInstruction"] = {"parts": [{"text": system}]}
        return f"{base_url}/models/{urllib.parse.quote(model, safe=':/-_.')}:generateContent", payload
    rows = [{"role": "system", "content": system}] if system else []
    rows += [{"role": str(m.get("role") or "user"), "content": str(m.get("content") or "")} for m in messages]
    # 不传输出上限：各家字段名不同（max_tokens / max_completion_tokens），思考型模型还会先占用额度
    payload = {"model": model, "messages": rows, "temperature": temperature}
    return base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions", payload


def _read_reply(protocol: str, data: Dict[str, Any]) -> Tuple[str, str]:
    """返回 (正文, 停止原因)。"""
    if protocol == "anthropic":
        blocks = [b for b in data.get("content") or [] if isinstance(b, dict) and b.get("type") == "text"]
        return "\n".join(str(b.get("text") or "") for b in blocks).strip(), str(data.get("stop_reason") or "")
    if protocol == "gemini":
        cand = (data.get("candidates") or [{}])[0]
        parts = (cand.get("content") or {}).get("parts") or []
        text = "\n".join(str(p.get("text") or "") for p in parts if isinstance(p, dict) and not p.get("thought"))
        return text.strip(), str(cand.get("finishReason") or (data.get("promptFeedback") or {}).get("blockReason") or "")
    choice = (data.get("choices") or [{}])[0]
    return str((choice.get("message") or {}).get("content") or "").strip(), str(choice.get("finish_reason") or "")


def chat_completion(
    skill_dir: Path,
    messages: List[Dict[str, str]],
    *,
    system: str = "",
    temperature: Optional[float] = None,
    timeout: int = DEFAULT_TIMEOUT,
) -> Dict[str, Any]:
    conn = _connection(skill_dir)
    if not conn["base_url"] or not conn["model"]:
        return {"ok": False, "error": "请先在「设置 → 模型 API」中填写完整的 Base URL 和模型名称"}
    if conn["missing_key"]:
        return {"ok": False, "error": "尚未配置 API Key，请先在「设置 → 模型 API」中填写并保存"}

    url, payload = _build_request(conn, messages, system, conn["temperature"] if temperature is None else float(temperature))
    quirk = (conn["base_url"], conn["model"])
    holder = payload.get("generationConfig", payload)
    if quirk in _NO_TEMPERATURE:
        holder.pop("temperature", None)
    t0 = time.monotonic()
    code, data = _http_json(url, conn["headers"], payload, timeout)
    if code in (400, 422) and "temperature" in holder and "temperature" in str(data.get("_http_error", "")).lower():
        holder.pop("temperature")
        _NO_TEMPERATURE.add(quirk)
        code, data = _http_json(url, conn["headers"], payload, timeout)
    ms = int((time.monotonic() - t0) * 1000)
    info = {"model": conn["model"], "provider": conn["provider"], "latency_ms": ms}
    if "_http_error" in data:
        return {"ok": False, "status": code, **info, "error": _explain_error(code, data["_http_error"])}
    text, reason = _read_reply(conn["protocol"], data)
    if not text:
        why = {
            "refusal": "模型拒绝回答这个问题", "max_tokens": "输出额度在思考阶段就用完了", "length": "输出额度在思考阶段就用完了",
        }.get(reason.lower(), f"停止原因：{reason or '未知'}")
        return {"ok": False, "status": code, **info, "error": f"模型没有返回正文（{why}），请重试或换一个模型"}
    return {"ok": True, "text": text, **info}


def list_models(skill_dir: Path) -> Dict[str, Any]:
    """向厂商查询这个 Key 现在能用的模型。"""
    conn = _connection(skill_dir)
    if not conn["base_url"]:
        return {"ok": False, "error": "请先填写 Base URL"}
    if conn["missing_key"]:
        return {"ok": False, "error": "请先填写 API Key，再拉取模型列表"}
    base = conn["base_url"]
    if base.endswith("/chat/completions"):
        base = base[: -len("/chat/completions")]
    query = {"anthropic": "?limit=1000", "gemini": "?pageSize=1000"}.get(conn["protocol"], "")
    code, data = _http_json(f"{base}/models{query}", conn["headers"], timeout=20)
    if "_http_error" in data:
        if code == 404:
            return {"ok": False, "error": "这家接口不提供模型列表，请到厂商控制台查看模型名后手动填写"}
        return {"ok": False, "status": code, "error": _explain_error(code, data["_http_error"])}
    if conn["protocol"] == "gemini":
        ids = [
            str(m.get("name") or "").split("/", 1)[-1] for m in data.get("models") or []
            if isinstance(m, dict) and "generateContent" in (m.get("supportedGenerationMethods") or [])
        ]
    else:
        skip = ("embed", "rerank", "whisper", "tts", "dall-e", "image", "moderation", "speech", "audio", "realtime", "video")
        ids = [str(m.get("id") or "") for m in data.get("data") or [] if isinstance(m, dict)]
        ids = [i for i in ids if not any(k in i.lower() for k in skip)]
    ids = sorted({i for i in ids if i})
    return {"ok": True, "models": ids, "current_available": conn["model"] in ids}


def test_connection(skill_dir: Path) -> Dict[str, Any]:
    res = chat_completion(
        skill_dir,
        [{"role": "user", "content": "请只回复 OK"}],
        system="You are a connectivity test endpoint. Reply with OK only.",
        timeout=60,
    )
    if res.get("ok"):
        return {**{k: res[k] for k in ("ok", "provider", "model", "latency_ms")}, "reply": res["text"][:40]}
    return res
