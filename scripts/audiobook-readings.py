"""Choose from reviewed spoken forms using the local Ollama pilot runtime."""
import importlib.util
import json
from pathlib import Path
import sys
import time

assist_path, log_path = map(Path, sys.argv[1:])
spec = importlib.util.spec_from_file_location("local_assist", assist_path)
assist = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assist)
entries = json.load(sys.stdin)
fields = {entry["term"]: {"enum": [None, *entry["options"]]} for entry in entries}
schema = {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
started = time.monotonic()
with assist.server(log_path, offline=True) as version:
    pinned = next(item for item in assist.request("/api/tags")["models"] if item["name"] == assist.MODEL)
    if pinned["digest"] != assist.DIGEST:
        raise ValueError("The local Qwen weight digest differs from the verified model")
    response = assist.request("/api/chat", {
        "model": assist.MODEL, "stream": False, "think": False, "format": schema,
        "keep_alive": "1m", "options": {"num_ctx": 4096, "num_predict": 512, "temperature": 0},
        "messages": [
            {"role": "system", "content": "你为有声书选读法。每个原词只可选择一个给出的读法，或用 null 保留原文。保留信息、数值和术语区别。若邻近已有完整解释，倾向清楚念出原符号或缩写，避免重复解释。不要改写句子。"},
            {"role": "user", "content": json.dumps(entries, ensure_ascii=False)},
        ],
    }, timeout=150)
    if response.get("done_reason") == "length":
        raise ValueError("Reading proposal was truncated")
    readings = json.loads(response["message"]["content"])
    if not isinstance(readings, dict) or readings.keys() != fields.keys():
        raise ValueError("Reading proposal does not match the requested terms")
    if any(value not in fields[term]["enum"] for term, value in readings.items()):
        raise ValueError("Reading proposal is outside the available options")
    loaded = assist.request("/api/ps")["models"]
    assist.request("/api/generate", {"model": assist.MODEL, "keep_alive": 0}, timeout=25)
    if assist.request("/api/ps")["models"]:
        raise RuntimeError("Reading model remained resident")
print(json.dumps({"readings": readings, "model": assist.MODEL, "digest": pinned["digest"],
                  "runtime": version["version"], "elapsed_s": round(time.monotonic() - started, 3),
                  "loaded_bytes": max((model.get("size", 0) for model in loaded), default=0),
                  "unloaded": True}, ensure_ascii=False))
