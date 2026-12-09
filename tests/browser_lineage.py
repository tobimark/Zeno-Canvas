"""Verify version links in Chrome against an isolated workspace with the local Mock."""
import os
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from browser_provider_admin import click, gateway


out = Path("test-results/lineage")
out.mkdir(exist_ok=True, parents=True)
with TemporaryDirectory(dir="test-results") as directory, gateway(directory) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    expect(page.locator("#save-state")).to_have_text("本地保存")
    link = page.locator('.relation[data-result="sample_output"]')
    source = page.locator('[data-obj="source"]')
    sample = page.locator('[data-obj="sample_output"]')
    click(page, "zoom-reset")
    for steps, percent in [(0, 100), (6, 33), (7, 10)]:
        for _ in range(steps):
            click(page, "zoom-out")
        expect(page.locator("#zoom-label")).to_have_text(f"{percent}%")
        metrics = link.evaluate("""group => {
            const line = group.querySelector('.relation-line'), tip = group.querySelector('.relation-tip');
            const screen = line.getScreenCTM(), triangle = tip.getBoundingClientRect();
            const end = line.getPointAtLength(line.getTotalLength()).matrixTransform(screen);
            return [parseFloat(getComputedStyle(line).strokeWidth) * screen.a,
                    triangle.width, triangle.height, end.x, end.y];
        }""")
        width, tip_w, tip_h, end_x, end_y = metrics
        assert abs(width-2.5) < .01 and abs(tip_w-8) < .01 and abs(tip_h-8) < .01, metrics
        box = sample.bounding_box()
        if percent == 10:
            assert abs(end_x-box["x"]-box["width"]/2) < .1 and abs(end_y-box["y"]) < .1
            assert link.bounding_box()["y"] < box["y"]-15
        else:
            assert abs(end_x-box["x"]) < .1 and abs(end_y-box["y"]-box["height"]/2) < .1
        page.screenshot(path=str(out/f"after-{percent}.png"))

    click(page, "fit")
    page.locator('[data-obj="ref1"]').click()
    expect(page.locator(".relation.active")).to_have_count(0)
    source.click()
    expect(page.locator(".relation.active")).to_have_count(1)
    click(page, "run")
    result = page.locator('.kind-image').filter(has=page.locator('.result-badge'))
    expect(result).to_have_count(1, timeout=16000)
    result_id = result.get_attribute("data-obj")
    branch = page.locator(f'.relation[data-result="{result_id}"] .relation-line')
    expect(page.locator(".relation")).to_have_count(2)
    assert branch.evaluate("""path => {
        const block = document.querySelector('[data-obj="sample_output"]').getBoundingClientRect();
        const length = path.getTotalLength();
        for(let i=0;i<=100;i++){
            const p = path.getPointAtLength(length*i/100).matrixTransform(path.getScreenCTM());
            if(p.x>block.left && p.x<block.right && p.y>block.top && p.y<block.bottom)return false;
        }
        return true;
    }""")
    click(page, "fit")
    source.click()
    expect(page.locator(".relation.active")).to_have_count(2)
    page.screenshot(path=str(out/"mock-branches.png"))
    click(page, "undo")
    expect(page.locator(".relation")).to_have_count(1)
    click(page, "redo")
    expect(branch).to_have_count(1)

    # Move the result above the source. Its link should enter the bottom edge during the drag.
    for _ in range(5):
        click(page, "zoom-out")
    a, b = source.bounding_box(), sample.bounding_box()
    sx, sy = b["x"]+b["width"]/2, b["y"]+b["height"]/2
    page.mouse.move(sx, sy)
    page.mouse.down()
    page.mouse.move(a["x"]+a["width"]/2, a["y"]-b["height"], steps=8)
    expect(link.locator("g")).to_have_attribute("transform", re.compile(r"rotate\(-90\)"))
    page.mouse.up()
    expect(page.locator("#save-state")).to_have_text("本地保存")
    page.reload()
    expect(link.locator("g")).to_have_attribute("transform", re.compile(r"rotate\(-90\)"))
    assert not errors, errors
    browser.close()
print("Lineage passed at 100%, 33% and 10%, with Mock branching, selection, dragging, undo/redo and reload.")
