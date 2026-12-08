"""Run the candidate's real browser and subprocess restart scenario independently."""
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(Path.cwd() / "tests"))
from browser_mh01_remediation import restart_history


Path("test-results").mkdir(exist_ok=True)
with sync_playwright() as runtime:
    browser = runtime.chromium.launch(headless=True, executable_path=os.environ["CHROMIUM_PATH"])
    with TemporaryDirectory(dir="test-results") as directory:
        outcome = restart_history(browser, Path(directory))
    browser.close()
(ROOT / "cold-restart.json").write_text(json.dumps(outcome, indent=2) + "\n", encoding="utf-8")
