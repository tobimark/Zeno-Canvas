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
    idle = {}
    for selected in (False, True):
        click(page, "fit")
        (source if selected else page.locator('[data-obj="ref1"]')).click()
        expect(page.locator(".relation.active")).to_have_count(int(selected))
        click(page, "zoom-reset")
        for steps, percent in [(0, 100), (6, 33), (7, 10)]:
            for _ in range(steps):
                click(page, "zoom-out")
            expect(page.locator("#zoom-label")).to_have_text(f"{percent}%")
            metrics = link.evaluate("""group => {
                const line = group.querySelector('.relation-line'), outline = group.querySelector('.relation-outline');
                const tip = group.querySelector('.relation-tip').getBoundingClientRect();
                const screen = line.getScreenCTM(), length = line.getTotalLength();
                const point = fraction => line.getPointAtLength(fraction * length).matrixTransform(screen);
                const width = path => {
                    const style = getComputedStyle(path);
                    return parseFloat(style.strokeWidth) * (style.vectorEffect === 'non-scaling-stroke' ? 1 : screen.a);
                };
                const mid = point(.5), hit = document.elementFromPoint(mid.x, mid.y);
                const end = point(1);
                return {width: width(line), outline: width(outline), tip: Math.min(tip.width, tip.height),
                        color: getComputedStyle(line).stroke, rimColor: getComputedStyle(outline).stroke,
                        passThrough: !!hit && !hit.closest('.relations'), x: end.x, y: end.y};
            }""")
            assert metrics["width"] >= 2.9 and metrics["tip"] >= 9.5, (percent, metrics)
            assert metrics["outline"] >= metrics["width"] + 2, (percent, metrics)
            assert metrics["color"] != metrics["rimColor"] and metrics["passThrough"], (percent, metrics)
            if selected:
                normal = idle[percent]
                assert metrics["color"] != normal["color"] and metrics["width"] > normal["width"], metrics
            else:
                idle[percent] = metrics
            box = sample.bounding_box()
            if percent < 100:
                assert abs(metrics["x"]-box["x"]-box["width"]/2) < .1 and abs(metrics["y"]-box["y"]) < .1
                assert link.bounding_box()["y"] < box["y"]-20
            else:
                assert abs(metrics["x"]-box["x"]) < .1 and abs(metrics["y"]-box["y"]-box["height"]/2) < .1
            state = "after" if selected else "unselected"
            page.screenshot(path=str(out/f"{state}-{percent}.png"))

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
    page.mouse.move(a["x"]+a["width"]/2, a["y"]-b["height"]/2-48, steps=8)
    expect(link.locator("g")).to_have_attribute("transform", re.compile(r"rotate\(-90\)"))
    page.mouse.up()
    expect(page.locator("#save-state")).to_have_text("本地保存")
    page.reload()
    expect(link.locator("g")).to_have_attribute("transform", re.compile(r"rotate\(-90\)"))
    assert not errors, errors
    browser.close()
print("Lineage passed at 100%, 33% and 10%, with Mock branching, selection, dragging, undo/redo and reload.")
