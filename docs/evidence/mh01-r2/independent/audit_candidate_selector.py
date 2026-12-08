"""Re-run the unchanged browser assertions with the history locator corrected."""
from pathlib import Path
import sys


path = Path("tests/browser_mh01_batch_recovery.py").resolve()
source = path.read_text(encoding="utf-8")
before = '''history.locator(f'[data-id="{old}"]').click()'''
after = '''page.locator(f'[data-mh="open-run"][data-id="{old}"]').click()'''
assert source.count(before) == 1
sys.path.insert(0, str(path.parent))
exec(compile(source.replace(before, after), str(path), "exec"), {"__name__": "__main__"})
