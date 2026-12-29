# -*- coding: utf-8 -*-
"""可选的模型接口（OpenAI 兼容的 /chat/completions）。

没有配置密钥时，界面全部走本地规则；配置之后，错误解释和意图预测会额外请求模型。
"""

import json
import os
import time
import urllib.error
import urllib.request

SETTINGS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "settings.json")

# 探测本地模型很慢（连接超时要等），缓存一段时间，别每次请求都探
_OLLAMA_CACHE = {"at": 0.0, "models": []}
_OLLAMA_TTL = 60.0


def load_settings():
    data = {"base_url": "", "api_key": "", "model": ""}
    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as handle:
            stored = json.load(handle)
        for key in data:
            if isinstance(stored.get(key), str):
                data[key] = stored[key]
    except (OSError, ValueError):
        pass
    return data


def save_settings(updates):
    data = load_settings()
    for key in ("base_url", "api_key", "model"):
        if key in updates and isinstance(updates[key], str):
            data[key] = updates[key].strip()
    # 先写临时文件再原子替换：写一半崩掉也不会留下半个 JSON
    temp_path = SETTINGS_PATH + ".tmp"
    with open(temp_path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temp_path, SETTINGS_PATH)
    return data


def public_settings():
    data = load_settings()
    return {
        "base_url": data["base_url"],
        "model": data["model"],
        "has_key": bool(data["api_key"]),
        "endpoint": _endpoint(data["base_url"]),
    }


def is_configured():
    data = load_settings()
    return bool(data["base_url"] and data["model"])


def _endpoint(base_url):
    url = (base_url or "").strip().rstrip("/")
    if not url:
        return ""
    if url.endswith("/chat/completions"):
        return url
    return url + "/chat/completions"


def probe_ollama(host="http://127.0.0.1:11434", timeout=0.8, force=False):
    """看看本机有没有装 Ollama（完全免费、离线可用）。返回模型名列表。"""
    now = time.time()
    if not force and (now - _OLLAMA_CACHE["at"]) < _OLLAMA_TTL:
        return list(_OLLAMA_CACHE["models"])

    models = []
    try:
        request = urllib.request.Request(host + "/api/tags", headers={"Connection": "close"})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.loads(response.read().decode("utf-8", errors="replace"))
        models = [item.get("name") for item in (data.get("models") or []) if item.get("name")]
    except Exception:
        models = []

    _OLLAMA_CACHE["at"] = now
    _OLLAMA_CACHE["models"] = models
    return list(models)


def ollama_config():
    """把 Ollama 包成 OpenAI 兼容配置；没装就返回 None。"""
    models = probe_ollama()
    if not models:
        return None
    # 优先挑体积小、快的模型
    preferred = None
    for candidate in models:
        if any(tag in candidate.lower() for tag in (":1b", ":3b", ":7b", "mini", "small")):
            preferred = candidate
            break
    return {
        "base_url": "http://127.0.0.1:11434/v1",
        "model": preferred or models[0],
        "api_key": "",
        "models": models,
    }


def active_config(probe=True):
    """返回当前可用的模型配置：优先用户填的，其次本机 Ollama。

    probe=False 时完全不联网，只读本地配置（用于不该被网络拖慢的接口）。
    """
    if is_configured():
        return load_settings(), "api"
    if not probe:
        return None, None
    ollama = ollama_config()
    if ollama:
        return ollama, "ollama"
    return None, None


def chat(messages, timeout=45, temperature=0.2, config=None):
    """调用模型，返回纯文本。失败时抛出 RuntimeError（带可读原因）。"""
    data = config or load_settings()
    if not data.get("base_url") or not data.get("model"):
        raise RuntimeError("还没有配置接口地址和模型名")

    payload = json.dumps(
        {"model": data["model"], "messages": messages, "temperature": temperature, "stream": False}
    ).encode("utf-8")

    headers = {"Content-Type": "application/json"}
    if data["api_key"]:
        headers["Authorization"] = "Bearer " + data["api_key"]

    request = urllib.request.Request(
        _endpoint(data["base_url"]), data=payload, headers=headers, method="POST"
    )

    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = json.loads(response.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", errors="replace")[:400]
        except Exception:
            pass
        raise RuntimeError(f"接口返回 HTTP {exc.code}：{detail or exc.reason}")
    except urllib.error.URLError as exc:
        raise RuntimeError(f"连不上接口：{exc.reason}")
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"请求失败：{exc}")

    try:
        return body["choices"][0]["message"]["content"].strip()
    except (KeyError, IndexError, TypeError):
        raise RuntimeError("接口返回的格式不是 OpenAI 兼容格式")