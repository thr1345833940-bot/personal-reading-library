"""Install the pinned Kokoro weights and voices outside the project directory."""
import hashlib
import shutil
import sys
import tempfile
import urllib.request
from pathlib import Path

REVISION = "f3ff3571791e39611d31c381e3a41a3af07b4987"
URL = f"https://huggingface.co/hexgrad/Kokoro-82M/resolve/{REVISION}/"
FILES = {
    "config.json": "5abb01e2403b072bf03d04fde160443e209d7a0dad49a423be15196b9b43c17f",
    "kokoro-v1_0.pth": "496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4",
    "voices/jf_alpha.pt": "1bf4c9dc69e45ee46183b071f4db766349aac5592acbcfeaf051018048a5d787",
    "voices/zf_xiaoxiao.pt": "cfaf6f2ded1ee56f1ff94fcd2b0e6cdf32e5b794bdc05b44e7439d44aef5887c",
}


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def install(directory):
    project = Path(__file__).resolve().parents[1]
    if directory.is_relative_to(project):
        raise ValueError("模型目录须位于项目仓库之外。")

    for path, expected in FILES.items():
        target = (directory / path).resolve()
        if not target.is_relative_to(directory):
            raise ValueError(f"模型路径已指向所选目录之外。{path}")
        if target.is_file() and digest(target) == expected:
            print(f"已核对 {path}", flush=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".kokoro-", delete=False) as file:
            temporary = Path(file.name)
        try:
            with urllib.request.urlopen(URL + path, timeout=45) as source, temporary.open("wb") as destination:
                shutil.copyfileobj(source, destination)
            if digest(temporary) != expected:
                raise ValueError(f"模型校验失败。{path}")
            temporary.replace(target)
            print(f"已安装 {path}", flush=True)
        finally:
            temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("用法 python3 scripts/fetch-kokoro.py <仓库外的模型目录>")
    install(Path(sys.argv[1]).expanduser().resolve())
