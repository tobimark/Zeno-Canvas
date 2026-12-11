"""Verify the checksum, documentation and first-edit workflow of the actual distribution."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.request import build_opener, ProxyHandler
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "test-results" / "release"


def verify_files(archive, folder):
    with ZipFile(archive) as bundle:
        assert bundle.testzip() is None, "Damaged ZIP member"
        for item in bundle.namelist():
            path = PurePosixPath(item)
            assert path.parts[0] == archive.stem and "\\" not in item and ":" not in item and ".." not in path.parts
            assert not set(path.parts) & {".git", "test-results", "local-data", ".cache", "node_modules"}
            assert not any(part.startswith(".env") or ".sqlite" in part for part in path.parts)
        bundle.extractall(folder)
        revision = bundle.comment.decode("ascii")
    root = folder / archive.stem
    for doc in root.rglob("*.md"):
        for url in re.findall(r"\[[^\]\n]+\]\(([^ )]+)\)", doc.read_text(encoding="utf-8")):
            target = url.split("#")[0]
            if target and "://" not in target and not target.startswith("mailto:"):
                assert (doc.parent / target).exists(), f"Missing link in {doc.name}: {target}"
    return root, revision


def start_from_archive(root, folder, env):
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    options = ({"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt"
               else {"start_new_session": True})
    log = folder / "start.txt"
    with log.open("wb") as stream:
        proc = subprocess.Popen([npm, "start"], cwd=root, env=env, stdout=stream, stderr=subprocess.STDOUT, **options)
        try:
            for _ in range(150):
                line = re.search(r"Zeno Canvas: (http://127\.0\.0\.1:(\d+))", log.read_text(encoding="utf-8", errors="replace"))
                if line or proc.poll() is not None:
                    break
                time.sleep(.1)
            assert line and int(line[2]) > 0, "npm start did not publish the assigned loopback port"
            fetch = build_opener(ProxyHandler({})).open
            with fetch(line[1] + "/api/models", timeout=5) as response:
                assert [m["id"] for m in json.load(response) if m["ready"]] == ["mock"]
            with fetch(line[1] + "/docs/", timeout=5) as response:
                assert "快速开始" in response.read().decode()
            clash = subprocess.run(["node", "server.mjs"], env={**env, "PORT": line[2]}, cwd=root,
                                   capture_output=True, timeout=10)
            assert clash.returncode == 1 and "已被占用" in clash.stderr.decode()
        finally:
            if proc.poll() is None:
                if os.name == "nt":
                    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], check=True, stdout=subprocess.DEVNULL)
                else:
                    os.killpg(proc.pid, signal.SIGTERM)
                proc.wait(timeout=10)


def main():
    version = json.loads((ROOT / "package.json").read_text())["version"]
    archive = OUT / f"Zeno-Canvas-{version}.zip"
    digest, filename = Path(str(archive) + ".sha256").read_text().split()
    with archive.open("rb") as stream:
        assert filename == archive.name and hashlib.file_digest(stream, "sha256").hexdigest() == digest
    env = {k: v for k, v in os.environ.items() if not k.startswith(("ZENO_", "OPENAI_", "ARK_")) and k != "CANVAS_URL"}
    with TemporaryDirectory(dir=OUT) as directory:
        folder = Path(directory)
        root, revision = verify_files(archive, folder)
        assert json.loads((root / "package.json").read_text())["version"] == version
        if (ROOT / ".git").exists():
            assert revision == subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        env.update(PORT="0", ZENO_DATA_DIR=str(folder / "workspace"), ZENO_MAX_PAID_CALLS="0", PYTHONUTF8="1")
        start_from_archive(root, folder, env)
        subprocess.run([sys.executable, "tests/browser_release_gate.py", "ReleaseGate.test_readme", "ReleaseGate.test_case_study"],
                       cwd=root, env=env, check=True)
    print(f"Verified {archive.name} at {revision}, SHA-256 {digest}")


if __name__ == "__main__":
    main()
