"""Verify MH-QA-08 through MH-QA-10 in Chrome against an isolated fixture."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from browser_provider_admin import (FIXTURE_KEYS, add_channel, call_log, confirm, gateway,
                                    mh, no_secret, open_models, prepare_grant, unlock)


OUT = Path(os.environ.get("ZENO_MH01_BATCH_OUTPUT", "test-results/mh01-r2/batches"))


def verify(browser, url, directory, width, height):
    page = browser.new_page(viewport={"width": width, "height": height})
    page.set_default_timeout(12000)
    posts, reads, stops, errors, outside = [], [], [], [], []

    def observe(request):
        if not request.url.startswith((url + "/", "blob:", "data:")):
            outside.append(request.url)
        path = request.url.removeprefix(url + "/api/admin/runs")
        if path == "" and request.method == "POST":
            posts.append(request.post_data_json["runId"])
        if path.startswith("/") and request.method == "GET":
            reads.append(path[1:])
        if path.endswith("/stop") and request.method == "POST":
            stops.append(path.split("/")[1])

    page.on("request", observe)
    page.on("pageerror", lambda error: errors.append(str(error)))
    assert page.goto(url).headers["x-zeno-fixture"] == "1"
    open_models(page)
    unlock(page, create=True)
    a = add_channel(page, "ark", "Alpha-A", FIXTURE_KEYS[0], ["seedream"])
    b = add_channel(page, "ark", "Beta-B", FIXTURE_KEYS[1], ["seedream"])

    def authorize(channel, count):
        binding = prepare_grant(page, channel, "test", ["gen-v1", "edit-v1"],
                                "Seedream 5.0 Flash", count, "0.20", f"{count * .2:.2f}")
        confirm(page)
        return binding

    binding_b = authorize(b, 2)
    binding_a = authorize(a, 6)
    form = page.locator('[data-mh-form="run"]')
    start = page.get_by_role("button", name="启动测试", exact=True)
    report = page.locator("#mh-run-report")
    stop = page.locator('[data-mh="stop"]')
    history = page.locator('[data-mh="open-run"]')

    def grant(label):
        return page.locator(".mh-grants article").filter(has_text=label)

    def configure(label, steps=1):
        grant(label).locator('[data-mh="test"]').click()
        expect(form).to_be_visible()
        expect(form.locator('input[name="step"]:checked')).to_have_count(1)
        if steps == 2:
            form.locator('input[value$="/edit-v1"]').check()

    def snapshot(label, section):
        section.scroll_into_view_if_needed()
        no_secret(page.locator("body").inner_text())
        page.screenshot(path=str(OUT / f"{label}-{width}.png"), animations="disabled")

    def jobs():
        ledger = sorted((json.loads(path.read_bytes()) for path in directory.glob("req_*.json")),
                        key=lambda item: item["sequence"])
        assert all(item["billing"]["actual"] is None for item in ledger)
        return [(item["routeSnapshot"]["bindingId"], item["status"], item["reserveMicros"])
                for item in ledger]

    def accounts():
        return [call["account"] for call in call_log(page, url)]

    def expect_balance(label, used, limit):
        expect(grant(label)).to_contain_text(f"占用 {used}/{limit} 次")

    def expect_steps(run_id, expected):
        run = json.loads((directory / f"run_{run_id}.json").read_bytes())
        present = {path.stem for path in directory.glob("req_*.json")}
        assert [step["jobId"] in present for step in run["steps"]] == expected

    def start_run():
        with page.expect_request(lambda request: request.method == "POST" and
                                 request.url == url + "/api/admin/runs") as pending:
            start.click()
        return pending.value.post_data_json["runId"]

    expect(form).to_be_visible()
    if width == 1280:
        mh(page, "channel", b)
        mh(page, "budget", binding_b)
    else:
        page.get_by_text("新建授权", exact=True).click()
        page.locator('select[name="channel"]').select_option(b)
    expect(page.locator('select[name="channel"]')).to_have_value(b)
    expect(page.locator(".mh-channel[aria-current=true]")).to_contain_text("Beta-B")
    expect(start).to_have_count(0)
    assert not posts and not jobs() and not accounts()
    snapshot("channel-cleared", grant("Beta-B"))
    configure("Beta-B")
    expect(form.locator('input:checked')).to_have_value(f"{binding_b}/gen-v1")
    expect(page.locator("#mh-test-editor")).to_contain_text("Beta-B")
    old = start_run()
    expect(report).to_contain_text("批次完成")
    expect_balance("Beta-B", 1, 2)
    expect_balance("Alpha-A", 0, 6)
    assert accounts() == [1] and jobs() == [(binding_b, "success", 200000)]
    snapshot("channel-confirmed", report)

    configure("Alpha-A", steps=2)
    expect(form.locator('input[value$="/gen-v1"]:checked')).to_have_value(f"{binding_a}/gen-v1")
    active = start_run()
    expect(stop).to_have_attribute("data-id", active)
    expect(report).to_contain_text("gen-v1")
    expect(report.locator("li").first).to_contain_text("执行中")
    if width == 1280:
        mh(page, "open-run", old)
        expect(report).to_contain_text("Beta-B")
        expect(stop).to_have_attribute("data-id", active)
        expect(start).to_be_disabled()
        snapshot("history-and-stop", report)
        mh(page, "stop", active)
    else:
        held = []
        page.route(f"**/api/admin/runs/{old}", lambda route: held.append(route), times=1)
        with page.expect_request(lambda request: request.url.endswith("/runs/" + old)):
            page.locator(f'[data-mh="open-run"][data-id="{old}"]').click()
        expect(page.locator("#provider-settings")).to_have_attribute("aria-busy", "true")
        expect(stop).to_have_attribute("data-id", active)
        expect(start).to_be_disabled()
        with page.expect_request(lambda request: request.url.endswith(f"/runs/{active}/stop")):
            stop.click()
        held.pop().continue_()
        expect(report).to_contain_text("Beta-B")
        snapshot("history-and-stop", report)
    expect(stop).to_have_count(0)
    expect(history).to_have_count(2)
    expect_balance("Alpha-A", 1, 6)
    expect(report).to_contain_text("Beta-B")
    assert accounts() == [1, 0] and stops == [active]
    assert jobs()[-1] == (binding_a, "cancelled", 200000)
    expect_steps(active, [True, False])
    mh(page, "open-run", active)
    expect(report).to_contain_text("未执行")

    # Drop an accepted response and the first status query. Recovery must use GET on the original ID.
    dropped = []

    def lose_reply(route):
        dropped.append(route.fetch().status)
        run_id = route.request.post_data_json["runId"]
        page.route(f"**/api/admin/runs/{run_id}", lambda query: query.abort(), times=1)
        route.abort()

    configure("Alpha-A", steps=2)
    page.route("**/api/admin/runs", lose_reply, times=1)
    lost = start_run()
    expect(page.get_by_text("网关可能已接单", exact=False)).to_be_visible()
    expect(start).to_be_disabled()
    snapshot("start-reply-lost", page.locator("#mh-test-editor"))
    expect(stop).to_have_attribute("data-id", lost)
    assert dropped == [200] and reads.count(lost) >= 2
    mh(page, "open-run", old)
    expect(report).to_contain_text("Beta-B")
    expect(stop).to_have_attribute("data-id", lost)
    expect_balance("Alpha-A", 3, 6)
    expect(history).to_have_count(3)
    expect(stop).to_have_count(0)
    expect(report).to_contain_text("Beta-B")
    assert posts == [old, active, lost]
    assert accounts() == [1, 0, 0, 0] and jobs()[-2:] == [(binding_a, "success", 200000)] * 2
    expect_steps(lost, [True, True])
    mh(page, "open-run", lost)
    expect(report).to_contain_text("批次完成")
    snapshot("start-reconciled", report)

    # A request lost before reaching the gateway never creates a job or consumes a reservation.
    configure("Alpha-A")
    page.route("**/api/admin/runs", lambda route: route.abort(), times=1)
    missing = start_run()
    expect(page.get_by_text("网关未找到该批次", exact=False)).to_be_visible()
    expect(start).to_be_enabled()
    assert reads.count(missing) >= 2
    assert len(posts) == 4 and len(jobs()) == 4 and accounts() == [1, 0, 0, 0]
    assert not (directory / f"run_{missing}.json").exists()
    assert page.evaluate("sessionStorage.getItem('zeno.pending-test-batch')") is None

    # Reload in the uncertainty window, then reconcile directly to a terminal report.
    # Status polling is held locally while the test waits for the fixture to finish.
    configure("Alpha-A")
    page.route("**/api/admin/runs", lose_reply, times=1)
    reloaded = start_run()
    page.route(f"**/api/admin/runs/{reloaded}", lambda query: query.abort())
    expect(page.get_by_text("网关可能已接单", exact=False)).to_be_visible()
    assert page.evaluate("sessionStorage.getItem('zeno.pending-test-batch')") == reloaded
    page.reload()
    open_models(page)
    expect(page.get_by_role("button", name="解锁", exact=True)).to_be_visible()
    for _ in range(100):
        run_path = directory / f"run_{reloaded}.json"
        if run_path.exists() and json.loads(run_path.read_bytes())["status"] == "complete":
            break
        page.wait_for_timeout(50)
    else:
        raise AssertionError("The fixture run did not finish during the reload")
    page.unroute(f"**/api/admin/runs/{reloaded}")
    unlock(page)
    mh(page, "tab", "grants")
    expect(report).to_contain_text("批次完成")
    expect_balance("Alpha-A", 4, 6)
    expect(history).to_have_count(4)
    assert reads.count(reloaded) >= 1 and posts.count(reloaded) == 1
    assert accounts() == [1, 0, 0, 0, 0] and jobs()[-1] == (binding_a, "success", 200000)
    assert not errors and not outside
    assert page.evaluate("sessionStorage.getItem('zeno.pending-test-batch')") is None
    page.close()
    return {"viewport": [width, height], "chrome": browser.version, "externalRequests": len(outside),
            "channelChange": {"oldChannelCalls": 0, "explicitBCalls": 1, "explicitBReserveMicros": 200000},
            "historyStop": {"stoppedOriginalId": True, "whileHistoryReplyHeld": width == 1440,
                            "firstStepReserveMicros": 200000, "laterCalls": 0},
            "lostReply": {"acceptedHttp": dropped[0], "originalIdReads": reads.count(lost),
                          "startPosts": posts.count(lost), "laterCallsWithoutStop": 1,
                          "totalReserveMicros": 400000, "finalHistoryCount": 3},
            "lostRequest": {"statusReads": reads.count(missing), "calls": 0, "reserveMicros": 0},
            "reloadToTerminal": {"originalIdReads": reads.count(reloaded), "startPosts": 1,
                                 "calls": 1, "reserveMicros": 200000, "finalHistoryCount": 4}}


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    scratch = Path("test-results")
    scratch.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.getenv("CHROMIUM_PATH"))
        for width, height in [(1280, 720), (1440, 900)]:
            with TemporaryDirectory(dir=scratch) as temporary, gateway(temporary, delay_ms=2400) as url:
                result = verify(browser, url, Path(temporary), width, height)
                (OUT / f"batch-recovery-{width}.json").write_text(
                    json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                print(f"{width}x{height}: MH-QA-08 through MH-QA-10 passed", flush=True)
        browser.close()
