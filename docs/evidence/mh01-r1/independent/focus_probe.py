"""Audit-only wrapper. Reuses all candidate assertions and adds Chrome focus evidence."""
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "candidate" / "tests"))
import browser_mh01_remediation as candidate


MODE = sys.argv[1]
OUTPUT = ROOT / ("focus-" + MODE)
OUTPUT.mkdir(exist_ok=True)
candidate.OUT = OUTPUT
original_hold = candidate.hold_refresh
trace = []


def snapshot(page):
    return page.evaluate("""() => ({
      focused: document.hasFocus(),
      visibility: document.visibilityState,
      modal: !!document.querySelector('.modal'),
      control: document.activeElement?.id || document.activeElement?.tagName,
      keyboard: window.auditKeyboard || []
    })""")


def trace_hold(page, keyboard=False):
    row = {"keyboard": keyboard, "before": snapshot(page)}
    trace.append(row)
    if keyboard:
        page.evaluate("""() => {
          window.auditKeyboard ||= [];
          if (window.auditObserver) return;
          window.auditObserver = true;
          addEventListener('keydown', event => {
            if (event.key === 'Enter' && event.ctrlKey) {
              window.auditKeyboard.push({focus: document.hasFocus(), trusted: event.isTrusted});
            }
          }, {capture:true, passive:true});
        }""")
    if keyboard and MODE == "front" and not row["before"]["focused"]:
        with page.expect_response(lambda response: response.url.endswith("/api/models")):
            page.bring_to_front()
        row["activated"] = snapshot(page)
        assert row["activated"]["focused"]
    try:
        intercepted = original_hold(page, keyboard)
        row["intercepted"] = True
        return intercepted
    finally:
        row.setdefault("intercepted", False)
        row["after"] = snapshot(page)
        (OUTPUT / "focus.json").write_text(json.dumps(trace, indent=2) + "\n", encoding="utf-8")


candidate.hold_refresh = trace_hold
with sync_playwright() as runtime:
    browser = runtime.chromium.launch(headless=True, executable_path=os.environ["CHROMIUM_PATH"])
    try:
        plan = "success,empty,denied,timeout"
        with TemporaryDirectory(dir="test-results") as directory, candidate.gateway(directory, plan) as url:
            try:
                record = candidate.exercise(browser, url, Path(directory), 1280, 720)
            except Exception:
                for context in browser.contexts:
                    for index, page in enumerate(context.pages):
                        page.screenshot(path=str(OUTPUT / ("failed-" + str(index) + ".png")))
                raise
        with TemporaryDirectory(dir="test-results") as directory:
            history = candidate.restart_history(browser, Path(directory))
        (OUTPUT / "targeted.json").write_text(
            json.dumps({"viewports": [record], "history": history}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    finally:
        browser.close()
