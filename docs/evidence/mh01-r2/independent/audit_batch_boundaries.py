"""Reproduce the slow-history Stop race and check Stop after ambiguous acceptance."""
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(Path.cwd() / "tests"))
from browser_provider_admin import FIXTURE_KEYS, add_channel, call_log, confirm, gateway
from browser_provider_admin import mh, no_secret, open_models, prepare_grant, unlock


OUTPUT = Path(os.environ.get("AUDIT_BATCH_OUTPUT", ROOT / "independent"))
OUTPUT.mkdir(parents=True, exist_ok=True)


def json_file(path):
    return json.loads(path.read_bytes())


def observe(browser, directory, url, width, height):
    page = browser.new_page(viewport={"width": width, "height": height})
    page.set_default_timeout(12000)
    paths = []
    outside = []
    errors = []
    base = url + "/api/admin/runs"

    def observe_request(request):
        if not request.url.startswith((url + "/", "blob:", "data:")):
            outside.append(request.url)
        if request.url.startswith(base):
            run_id = request.post_data_json["runId"] if request.method == "POST" and request.url == base else None
            paths.append({"method": request.method, "path": request.url.removeprefix(url), "startId": run_id})

    page.on("request", observe_request)
    page.on("pageerror", lambda error: errors.append(str(error)))
    assert page.goto(url).headers["x-zeno-fixture"] == "1"
    open_models(page)
    unlock(page, create=True)
    channel_label = "Independent audit channel"
    channel = add_channel(page, "ark", channel_label, FIXTURE_KEYS[0], ["seedream"])
    binding = prepare_grant(page, channel, "test", ["gen-v1", "edit-v1"], "Seedream 5.0 Flash", 7, "0.20", "1.40")
    confirm(page)
    start = page.get_by_role("button", name="启动测试", exact=True)
    report = page.locator("#mh-run-report")
    balance = page.locator(".mh-grants article").filter(has_text=channel_label)

    def started():
        with page.expect_request(lambda request: request.method == "POST" and request.url == base) as post:
            start.click()
        return post.value.post_data_json["runId"]

    def steps_for(run_id):
        batch = json_file(directory / f"run_{run_id}.json")
        steps = []
        for step in batch["steps"]:
            path = directory / (step["jobId"] + ".json")
            if not path.exists():
                steps.append({"status": "not-admitted", "reserveMicros": 0})
                continue
            job = json_file(path)
            assert job["routeSnapshot"]["bindingId"] == binding
            assert job["billing"]["actual"] is None
            steps.append({"status": job["status"], "reserveMicros": job["reserveMicros"]})
        return {"runStatus": batch["status"], "steps": steps}

    def take(name):
        no_secret(page.locator("body").inner_text())
        page.screenshot(path=str(OUTPUT / f"{name}-{width}.png"), animations="disabled")

    def configure():
        balance.locator('[data-mh="test"]').click()
        page.locator('input[value$="/edit-v1"]').check()

    old = started()
    expect(report).to_contain_text("批次完成")
    expect(balance).to_contain_text("占用 1/7 次")
    expect(start).to_be_enabled()
    configure()
    active = started()
    stop = page.locator(f'[data-mh="stop"][data-id="{active}"]')
    expect(stop).to_be_visible()
    expect(report.locator("li").first).to_contain_text("在途")
    held = []
    page.route(f"{base}/{old}", lambda route: held.append(route), times=1)
    with page.expect_request(lambda request: request.method == "GET" and request.url == f"{base}/{old}"):
        page.locator(f'[data-mh="open-run"][data-id="{old}"]').click()
    for _ in range(30):
        if held:
            break
        page.wait_for_timeout(20)
    assert len(held) == 1
    settings = page.locator("#provider-settings")
    expect(settings).to_have_attribute("aria-busy", "true")
    expect(stop).to_be_visible()
    expect(stop).to_be_enabled()
    page.evaluate("""() => {
      document.addEventListener('click', event => {
        const button = event.target.closest('[data-mh="stop"]');
        if (button) window.auditStopClick = {trusted:event.isTrusted,
          runId:button.dataset.id, busy:document.querySelector('#provider-settings').getAttribute('aria-busy')};
      }, {capture:true,once:true});
    }""")
    stop.click()
    page.wait_for_timeout(225)
    stop_click = page.evaluate("window.auditStopClick")
    assert stop_click == {"trusted": True, "runId": active, "busy": "true"}, stop_click
    state_at_click = steps_for(active)
    assert state_at_click["steps"][0]["status"] in {"running", "cancelled"}, state_at_click
    assert state_at_click["steps"][1]["status"] == "not-admitted", state_at_click
    early_stops = sum(row["method"] == "POST" and row["path"] == f"/api/admin/runs/{active}/stop" for row in paths)
    take("slow-history-stop")
    held[0].continue_()
    expect(balance).to_contain_text("占用 " + ("2" if early_stops else "3") + "/7 次")
    expect(stop).to_have_count(0)
    expect(report).to_contain_text("批次完成")
    delayed_stop = {
        "openedHistoryId": old,
        "activeId": active,
        "click": stop_click,
        "stateAtClick": state_at_click,
        "stopPostsBeforeHistoryRelease": early_stops,
        "stopPostsTotal": sum(row["method"] == "POST" and row["path"] == f"/api/admin/runs/{active}/stop" for row in paths),
        **steps_for(active),
    }

    configure()
    dropped = []

    def lose_start(route):
        dropped.append(route.fetch().status)
        route.abort()

    page.route(base, lose_start, times=1)
    recovered = started()
    recovered_stop = page.locator(f'[data-mh="stop"][data-id="{recovered}"]')
    expect(recovered_stop).to_be_visible()
    expect(recovered_stop).to_be_enabled()
    recovered_stop.click()
    expect(recovered_stop).to_have_count(0)
    expect(report).to_contain_text("未执行")
    terminal = steps_for(recovered)
    recovered_stops = sum(row["method"] == "POST" and row["path"] == f"/api/admin/runs/{recovered}/stop" for row in paths)
    recovered_reads = sum(row["method"] == "GET" and row["path"] == f"/api/admin/runs/{recovered}" for row in paths)
    assert dropped == [200] and recovered_stops == 1 and recovered_reads >= 1
    assert terminal == {"runStatus": "stopped", "steps": [
        {"status": "cancelled", "reserveMicros": 200000}, {"status": "not-admitted", "reserveMicros": 0}
    ]}
    take("recovered-and-stopped")
    calls = [call["account"] for call in call_log(page, url)]
    assert calls == ([0] * (3 if early_stops else 4)), calls
    assert not outside and not errors, (outside, errors)
    page.close()
    return {"viewport": [width, height], "chrome": browser.version, "slowHistoryStop": delayed_stop,
            "recoveredStop": {"runId": recovered, "acceptedResponseDropped": dropped[0], "statusReads": recovered_reads,
                              "stopPosts": recovered_stops, **terminal},
            "fixtureAccounts": calls, "externalRequests": len(outside)}


Path("test-results").mkdir(exist_ok=True)
widths = {"1280": (1280, 720), "1440": (1440, 900)}
sizes = [widths[key] for key in sys.argv[1:]] or list(widths.values())
with sync_playwright() as runtime:
    browser = runtime.chromium.launch(headless=True, executable_path=os.environ["CHROMIUM_PATH"])
    for width, height in sizes:
        with TemporaryDirectory(dir="test-results") as directory, gateway(directory, delay_ms=2400) as url:
            result = observe(browser, Path(directory), url, width, height)
        (OUTPUT / f"boundaries-{width}.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        print(f"{width}×{height} slow-history stop POSTs: {result['slowHistoryStop']['stopPostsTotal']}", flush=True)
    browser.close()
