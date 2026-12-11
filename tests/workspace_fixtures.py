"""Read fixture ledgers or inject failures only in explicitly marked disposable workspaces."""
from contextlib import closing, contextmanager
import json
import os
from pathlib import Path
import sqlite3
from urllib.parse import urljoin

def ledger_rows(root, kind="job"):
    file = Path(root) / "data" / "workspace.sqlite"
    with closing(sqlite3.connect(file.resolve().as_uri()+"?mode=ro", uri=True)) as db:
        return [json.loads(row[0]) for row in db.execute("SELECT doc FROM ledger WHERE kind=?", (kind,))]

@contextmanager
def fault_db(page):
    marker = Path(os.environ["ZENO_DISPOSABLE_MARKER"]).resolve(strict=True)
    stats = page.request.get(urljoin(page.url,"/api/workspace/stats")).json()
    directory = Path(stats["directory"]).resolve(strict=True)
    assert marker.name == "fault-fixture" and directory.is_relative_to(marker.parent)
    assert marker.parent.is_relative_to(Path("test-results").resolve())
    with closing(sqlite3.connect(directory / "workspace.sqlite")) as db, db:
        yield db

def fresh_example(page):
    from playwright.sync_api import expect
    page.locator('[data-act="project-menu"]').click()
    old=page.evaluate("sessionStorage.getItem('zeno:active-project')")
    page.locator('[data-act="restore-demo"]').click()
    page.wait_for_function("old=>sessionStorage.getItem('zeno:active-project')!==old",arg=old)
    expect(page.locator('#rename-form')).to_have_count(0)
    expect(page.locator('[data-obj="source"]')).to_be_visible()
    expect(page.locator('#save-state')).to_have_text('本地保存')
