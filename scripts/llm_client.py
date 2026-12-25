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
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

PROVIDERS: Dict[str, Dict[str, Any]] = {
    "deepseek": {
        "label": "DeepSeek",
        "protocol": "openai",
        "base_url": "https://api.deepseek.com/v1",
        "default_model": "deepseek-chat",
        "models": ["deepseek-chat", "deepseek-reasoner"],
        "key_optional": False,
    },
    "openai": {
        "label": "OpenAI",
        "protocol": "openai",
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4o-mini",
        "models": ["gpt-4o-mini", "gpt-4o", "o3-mini"],
        "key_optional": False,
    },
    "anthropic": {
        "label": "Claude (Anthropic)",
        "protocol": "anthropic",
        "base_url": "https://api.anthropic.com/v1",
        "default_model": "claude-sonnet-4-20250514",
        "models": ["claude-sonnet-4-20250514", "claude-3-5-haiku-20241022"],
        "key_optional": False,
    },
    "gemini": {
        "label": "Google Gemini",
        "protocol": "gemini",
        "base_url": "https://generativelanguage.googleapis.com/v1beta",
        "default_model": "gemini-2.5-flash",
        "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
        "key_optional": False,
    },
    "qwen": {
        "label": "通义千问 (DashScope)",
        "protocol": "openai",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "default_model": "qwen-plus",
        "models": ["qwen-plus", "qwen-max", "qwen-turbo"],
        "key_optional": False,
    },
    "zhipu": {
        "label": "智谱 GLM",
        "protocol": "openai",
        "base_url": "https://open.bigmodel.cn/api/paas/v4",
        "default_model": "glm-4-flash",
        "models": ["glm-4-flash", "glm-4-plus", "glm-4-air"],
        "key_optional": False,
    },
    "moonshot": {
        "label": "Moonshot (Kimi)",
        "protocol": "openai",
        "base_url": "https://api.moonshot.cn/v1",
        "default_model": "moonshot-v1-8k",
        "models": ["moonshot-v1-8k", "moonshot-v1-32k"],
        "key_optional": False,
    },
    "siliconflow": {
        "label": "硅基流动 (SiliconFlow)",
        "protocol": "openai",
        "base_url": "https://api.siliconflow.cn/v1",
        "default_model": "Qwen/Qwen2.5-72B-Instruct",
        "models": ["Qwen/Qwen2.5-72B-Instruct", "deepseek-ai/DeepSeek-V3"],
        "key_optional": False,
    },
    "volcengine": {
        "label": "火山方舟 (豆包)",
        "protocol": "openai",
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "default_model": "doubao-1-5-pro-32k-250115",
        "models": ["doubao-1-5-pro-32k-250115"],
        "key_optional": False,
    },
    "openrouter": {
        "label": "OpenRouter",
        "protocol": "openai",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "deepseek/deepseek-chat-v3-0324",
        "models": ["deepseek/deepseek-chat-v3-0324", "openai/gpt-4o-mini", "anthropic/claude-3.5-sonnet"],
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
    cur["enabled"] = bool(cur.get("api_key") or meta.get("key_optional")) and bool(cur.get("base_url")) and bool(cur.get("model"))

    p = config_path(skill_dir)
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
        "providers": PROVIDERS,
    }


def _http_post_json(url: str, payload: Dict[str, Any], headers: Dict[str, str], timeout: int = 45) -> Tuple[int, Dict[str, Any]]:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", **headers}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        err_body = ""
        try:
            err_body = e.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        try:
            parsed = json.loads(err_body)
            msg = parsed.get("error", {}).get("message") if isinstance(parsed.get("error"), dict) else (parsed.get("message") or err_body[:240])
        except Exception:
            msg = err_body[:240] or str(e)
        return e.code, {"_http_error": msg}
    except urllib.error.URLError as e:
        return 0, {"_http_error": f"网络无法连接目标接口：{e.reason}"}
    except TimeoutError:
        return 0, {"_http_error": "请求超时（45秒），请检查网络或代理设置"}
    except Exception as e:
        return 0, {"_http_error": str(e)}


def chat_completion(
    skill_dir: Path,
    messages: List[Dict[str, str]],
    *,
    system: str = "",
    temperature: Optional[float] = None,
    max_tokens: int = 1600,
    timeout: int = 45,
) -> Dict[str, Any]:
    cfg = load_config(skill_dir)
    prov = str(cfg.get("provider") or "deepseek")
    meta = PROVIDERS.get(prov, PROVIDERS["custom"])
    key = str(cfg.get("api_key") or "").strip()
    base_url = str(cfg.get("base_url") or meta["base_url"]).strip().rstrip("/")
    model = str(cfg.get("model") or meta["default_model"]).strip()
    protocol = str(cfg.get("protocol") or meta["protocol"]).strip().lower()
    temp = float(cfg.get("temperature", 0.4)) if temperature is None else float(temperature)

    if not base_url or not model:
        return {"ok": False, "error": "请先在「设置 → 模型 API」中填写完整的 Base URL 和模型名称"}
    if not key and not meta.get("key_optional"):
        return {"ok": False, "error": "尚未配置 API Key，请先在「设置 → 模型 API」中填写并保存"}

    t0 = time.monotonic()

    if protocol == "anthropic":
        url = f"{base_url}/messages"
        payload: Dict[str, Any] = {
            "model": model,
            "max_tokens": max_tokens,
            "temperature": temp,
            "messages": [{"role": m["role"], "content": m["content"]} for m in messages if m.get("role") in ("user", "assistant")],
        }
        if system:
            payload["system"] = system
        code, data = _http_post_json(
            url,
            payload,
            {"x-api-key": key, "anthropic-version": "2023-06-01"},
            timeout=timeout,
        )
        ms = int((time.monotonic() - t0) * 1000)
        if code != 200 or "_http_error" in data:
            return {"ok": False, "status": code, "latency_ms": ms, "error": f"Anthropic 接口返回 {code}：{data.get('_http_error', '未知错误')}"}
        blocks = data.get("content") or []
        text = "\n".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text").strip()
        return {"ok": True, "text": text, "model": model, "provider": prov, "latency_ms": ms}

    if protocol == "gemini":
        encoded_model = urllib.parse.quote(model, safe=":/-_.")
        url = f"{base_url}/models/{encoded_model}:generateContent?key={urllib.parse.quote(key)}"
        contents = []
        for m in messages:
            role = "model" if m.get("role") == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": str(m.get("content") or "")}]})
        payload = {
            "contents": contents,
            "generationConfig": {"temperature": temp, "maxOutputTokens": max_tokens},
        }
        if system:
            payload["systemInstruction"] = {"parts": [{"text": system}]}
        code, data = _http_post_json(url, payload, {}, timeout=timeout)
        ms = int((time.monotonic() - t0) * 1000)
        if code != 200 or "_http_error" in data:
            return {"ok": False, "status": code, "latency_ms": ms, "error": f"Gemini 接口返回 {code}：{data.get('_http_error', '未知错误')}"}
        cands = data.get("candidates") or []
        parts = ((cands[0].get("content") or {}).get("parts") or []) if cands else []
        text = "\n".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
        return {"ok": True, "text": text, "model": model, "provider": prov, "latency_ms": ms}

    # Default: OpenAI-compatible /chat/completions
    url = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"
    full_msgs: List[Dict[str, str]] = []
    if system:
        full_msgs.append({"role": "system", "content": system})
    for m in messages:
        full_msgs.append({"role": str(m.get("role") or "user"), "content": str(m.get("content") or "")})
    headers: Dict[str, str] = {}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    payload = {
        "model": model,
        "messages": full_msgs,
        "temperature": temp,
        "max_tokens": max_tokens,
    }
    code, data = _http_post_json(url, payload, headers, timeout=timeout)
    ms = int((time.monotonic() - t0) * 1000)
    if code != 200 or "_http_error" in data:
        return {"ok": False, "status": code, "latency_ms": ms, "error": f"接口返回 {code}：{data.get('_http_error', '未知错误')}"}
    choices = data.get("choices") or []
    msg = (choices[0].get("message") or {}) if choices else {}
    text = str(msg.get("content") or "").strip()
    return {"ok": True, "text": text, "model": model, "provider": prov, "latency_ms": ms}


def test_connection(skill_dir: Path) -> Dict[str, Any]:
    res = chat_completion(
        skill_dir,
        [{"role": "user", "content": "请只回复 OK"}],
        system="You are a connectivity test endpoint. Reply with OK only.",
        temperature=0.0,
        max_tokens=16,
        timeout=20,
    )
    if res.get("ok"):
        return {
            "ok": True,
            "provider": res.get("provider"),
            "model": res.get("model"),
            "latency_ms": res.get("latency_ms"),
            "reply": (res.get("text") or "")[:40],
        }
    return res
