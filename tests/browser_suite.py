"""Run every offline browser regression with a separate log and a machine-readable result."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import traceback

from browser_mh01_matrix import execute, GROUPS


OUT = Path("test-results/release-gate/full")
STANDALONE = (
    "release_gate", "rc", "media", "video", "candidates", "model_center", "workspace", "selection_guidance",
    "provider_admin", "mh01_remediation", "mh01_batch_recovery", "studio", "docs", "lineage",
)


def standalone(name):
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("ZENO_", "OPENAI_", "ARK_")) and k != "CANVAS_URL"}
    env.update(PYTHONUTF8="1", ZENO_GATE_OUTPUT=str(OUT / "screens"), ZENO_RC_OUT=str(OUT / "rc"))
    with (OUT / (name + ".txt")).open("wb") as log:
        return subprocess.run([sys.executable, f"tests/browser_{name}.py"], env=env,
                              stdout=log, stderr=subprocess.STDOUT).returncode


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rows = []
    suites = [(name, mode) for mode, names in GROUPS.items() for name in names]
    suites.extend((name, None) for name in STANDALONE)
    for name, mode in suites:
        label = f"{name}-{mode}" if mode else name
        started = time.monotonic()
        try:
            if mode:
                row = execute(name, mode, OUT)
            else:
                code = standalone(name)
                row = {"test": label, "exit": code, "seconds": round(time.monotonic() - started, 2)}
                print(label, code, flush=True)
        except Exception:
            (OUT / (label + ".txt")).write_text(traceback.format_exc(), encoding="utf-8")
            row = {"test": label, "exit": 1, "seconds": round(time.monotonic() - started, 2)}
            print(label, "failed to finish", flush=True)
        rows.append(row)
    (OUT / "results.json").write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    failures = [row["test"] for row in rows if row["exit"]]
    print(f"{len(rows) - len(failures)}/{len(rows)} passed. Logs: {OUT}", flush=True)
    return bool(failures)


if __name__ == "__main__":
    sys.exit(main())
