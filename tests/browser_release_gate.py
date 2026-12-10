"""Exercise the shipped local server with fresh workspaces and no provider credentials."""
import base64
import json
import os
from pathlib import Path
import re
import socket
import subprocess
from tempfile import TemporaryDirectory
import time
import unittest
from urllib.request import build_opener, ProxyHandler

from playwright.sync_api import expect, sync_playwright
from workspace_fixtures import fresh_example


OUT = Path(os.environ.get("ZENO_GATE_OUTPUT", "test-results/release-gate"))
PROMPT = "把沙发换成浅米色布艺，保留窗外景色和地毯"


class ReleaseGate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        OUT.mkdir(exist_ok=True, parents=True)
        runtime = sync_playwright().start()
        cls.addClassCleanup(runtime.stop)
        cls.browser = runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        cls.addClassCleanup(cls.browser.close)
        print("Browser", cls.browser.version, flush=True)

    def setUp(self):
        directory = self.enterContext(TemporaryDirectory(dir=OUT))
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        self.url = f"http://127.0.0.1:{port}"
        env = {k: v for k, v in os.environ.items() if not k.startswith(("ZENO_", "OPENAI_", "ARK_"))}
        env.update(PORT=str(port), ZENO_DATA_DIR=str(Path(directory).resolve()), ZENO_MAX_PAID_CALLS="0")
        server = subprocess.Popen(["node", "server.mjs"], env=env, stdout=subprocess.DEVNULL,
                                  creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self.addCleanup(server.wait, 10)
        self.addCleanup(server.terminate)
        fetch = build_opener(ProxyHandler({})).open
        for _ in range(80):
            try:
                with fetch(self.url + "/api/models", timeout=1) as response:
                    self.assertIsNone(response.headers.get("x-zeno-fixture"))
                    self.assertEqual([m["id"] for m in json.load(response) if m["ready"]], ["mock"])
                break
            except OSError:
                if server.poll() is not None:
                    self.fail("Local server exited before becoming ready")
                time.sleep(.1)
        else:
            self.fail("Local server did not start")
        self.page = self.browser.new_page(viewport={"width": 1280, "height": 720}, accept_downloads=True)
        self.addCleanup(self.page.context.close)
        self.errors = []
        self.outside = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.on("request", lambda r: self.outside.append(r.url)
                     if not r.url.startswith((self.url + "/", "blob:", "data:")) else None)
        self.page.set_default_timeout(6000)

    def tearDown(self):
        self.assertEqual(self.errors, [])
        self.assertEqual(self.outside, [])

    def start(self):
        self.page.goto(self.url)
        expect(self.page.locator("#save-state")).to_have_text("本地保存")

    def action(self, name):
        self.page.locator(f'button[data-act="{name}"]:visible').first.click()

    def backup(self, button="export"):
        with self.page.expect_download(timeout=10000) as downloaded:
            self.action(button)
        return json.loads(downloaded.value.path().read_bytes())

    def assert_original_pixels(self, source, result, x=0, y=0):
        changed = self.page.evaluate("""async ({source,result,x,y}) => {
            const load = async url => {
                const image = new Image();
                image.src = url;
                await image.decode();
                return image;
            };
            const [before,after] = await Promise.all([load(source),load(result)]);
            const w = before.naturalWidth, h = before.naturalHeight;
            const read = (image, left, top) => {
                const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
                const ctx = canvas.getContext('2d', {willReadFrequently: true});
                ctx.drawImage(image, 0, 0);
                return ctx.getImageData(left, top, w, h).data;
            };
            const original = read(before,0,0), region = read(after,x,y);
            return region.reduce((count,value,index) => count + (value !== original[index]), 0);
        }""", {"source": source, "result": result, "x": x, "y": y})
        self.assertEqual(changed, 0)

    def test_outpaint_sketch_crosses_gray_source_edge(self):
        self.start()
        p = self.page
        src = p.evaluate("""() => {
            const canvas = document.createElement('canvas');
            canvas.width = 1600; canvas.height = 720;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#1534be'; ctx.fillRect(0,0,1280,720);
            ctx.fillStyle = '#d7d7d7'; ctx.fillRect(1280,0,320,720);
            return canvas.toDataURL();
        }""")
        image = dict(id="gray", kind="image", title="带灰边的底图", src=src, x=20, y=20,
                     w=640, h=288, pixelWidth=1600, pixelHeight=720, annotations=[])
        project = dict(version=1,id="old-gray",name="灰边扩画",updatedAt=1,objects=[image],
                       jobs=[],relations=[],settings=dict(defaultModel="mock"))
        p.locator("#project-input").set_input_files(dict(name="gray.canvas.json",mimeType="application/json",
                                                         buffer=json.dumps(project).encode()))
        p.locator('[data-obj="gray"]').click()
        self.action("expand-image")
        form = p.locator("#expand-form")
        form.locator("[name=amount]").select_option(".10")
        canvas = form.locator("canvas")
        strip = form.locator(".expand-strip")
        self.assertIn("repeating-linear-gradient", strip.evaluate("el => getComputedStyle(el).backgroundImage"))
        box = canvas.bounding_box()
        self.assertAlmostEqual(strip.bounding_box()["width"]/box["width"], 160/1760, delta=.002)
        for tool in ["椭圆", "矩形"]:
            form.get_by_role("button", name=tool, exact=True).click()
            # Start on the old blue image and cross the gray portion into this extension.
            p.mouse.move(box["x"]+box["width"]*.65, box["y"]+box["height"]*.2)
            p.mouse.down()
            p.mouse.move(box["x"]+box["width"]*.97, box["y"]+box["height"]*.75, steps=12)
            p.mouse.up()
            if tool=="椭圆":
                p.screenshot(path=str(OUT/"ellipse-across-original-and-extension.png"), animations="disabled")
            closed = canvas.evaluate("""c => {
                const ctx=c.getContext('2d');
                const pixels=ctx.getImageData(0,0,c.width,c.height).data;
                const ink=(x,y)=>pixels[(y*c.width+x)*4+3]>100;
                const x=Math.round(c.width*.81), y=Math.round(c.height*.47);
                return !ink(x,y) && [
                    [1,0],[-1,0],[0,1],[0,-1],
                ].every(([dx,dy])=>{
                    for(let i=1;i<c.width+c.height;i++){
                        const u=x+i*dx,v=y+i*dy;
                        if(u<0||u>=c.width||v<0||v>=c.height)return false;
                        if(ink(u,v))return true;
                    }
                });
            }""")
            self.assertTrue(closed, tool)
            if tool=="椭圆":
                form.get_by_role("button",name="撤销一笔").click()
        form.get_by_role("button",name="仅创建底图").click()
        expect(form).to_have_count(0)
        obj = p.locator(".kind-image.selected .image-body > img").first
        samples=obj.evaluate("""async img=>{
            await img.decode();
            const ctx=new OffscreenCanvas(1760,720).getContext('2d'); ctx.drawImage(img,0,0);
            const inkAt=(x,y)=>{
                const bytes=ctx.getImageData(x-3,y-3,7,7).data;
                return bytes.some((v,i)=>i%4===0 && v===32 && bytes[i+1]===32 && bytes[i+2]===32);
            };
            const pixel=(x,y)=>[...ctx.getImageData(x,y,1,1).data].slice(0,3);
            return {stroke:[1200,1550,1650].map(x=>inkAt(x,144)),
                    untouched:[pixel(500,500),pixel(1500,20),pixel(1700,20)]};
        }""")
        self.assertEqual(samples["stroke"],[False,False,False])
        self.assertEqual(samples["untouched"],[[21,52,190],[215,215,215],[215,215,215]])
        draft = p.locator(".kind-image.selected")
        draft_id = draft.get_attribute("data-obj")
        expect(draft.locator(".outpaint-sketch-layer")).to_be_visible()
        expect(p.locator("#save-state")).to_have_text("本地保存")
        saved = self.backup()
        stored = next(item for item in saved["objects"] if item["id"] == draft_id)
        paths = stored["outpaintSketchPaths"]
        self.assertEqual(len(paths), 1)
        self.assert_original_pixels(src, stored["src"])
        p.reload()
        restored = p.locator(f'[data-obj="{draft_id}"]')
        expect(restored.locator(".outpaint-sketch-layer")).to_be_visible()
        stored_again = next(item for item in self.backup()["objects"] if item["id"] == draft_id)
        self.assertEqual(stored_again["outpaintSketchPaths"], paths)
        saved["name"] = "导入的跨边界草图"
        # A regular canvas brush object added on top of the prepared draft.
        saved["objects"].append(dict(id="canvas-mark",kind="stroke",points=[[0,0],[1,1]],
                                     x=stored["x"]+.12*stored["w"],y=stored["y"]+.1*stored["h"],
                                     w=.1*stored["w"],h=.08*stored["h"]))
        p.locator("#project-input").set_input_files(dict(name="sketch.canvas.json",mimeType="application/json",
                                                         buffer=json.dumps(saved).encode()))
        expect(p.locator("#project-name")).to_have_text(saved["name"])
        expect(restored.locator(".outpaint-sketch-layer")).to_be_visible()
        restored.click(position={"x":30,"y":30})
        if not p.locator("#composer").is_visible():
            self.action("composer")
        self.action("request-preview")
        p.locator(".request-brief + details summary").click()
        request = json.loads(p.locator(".json-view").first.inner_text())
        combined = request["canvasGuide"]["paths"]
        self.assertEqual(combined[:-1], paths)
        self.assertEqual(len(combined[-1]), 2)
        for actual,(x,y) in zip(combined[-1],[(.12,.1),(.22,.18)]):
            self.assertAlmostEqual(actual["x"], x)
            self.assertAlmostEqual(actual["y"], y)
        self.assertTrue(request["canvasGuide"]["separate"])
        strokes = p.evaluate("""async ({src,request})=>{
            const image = new Image(); image.src=src; await image.decode();
            const {guidedImage} = await import('/src/outpaint.js');
            const ctx=guidedImage(image,request).getContext('2d');
            return [1200,1550,1650].map(x=>{
                const bytes=ctx.getImageData(x-3,141,7,7).data;
                return bytes.some((v,i)=>i%4===0 && v===32 && bytes[i+1]===32 && bytes[i+2]===32);
            });
        }""", {"src":stored["src"], "request":request})
        self.assertEqual(strokes,[True,True,True])

    def test_outpaint(self):
        self.start()
        p = self.page
        fresh_example(p)
        original = self.backup()
        self.action("expand-image")
        form = p.locator("#expand-form")
        for side, size in [("left", "1200 × 660"), ("top", "960 × 825"), ("bottom", "960 × 825"), ("right", "1200 × 660")]:
            form.locator("[name=side]").select_option(side)
            expect(p.locator("#expand-dimensions")).to_have_text(f"960 × 660 → {size} 像素")
        expect(p.locator("#toast")).to_be_hidden()
        p.screenshot(path=str(OUT / "outpaint-setup.png"), animations="disabled")
        form.get_by_role("button", name="仅创建底图").click()
        expect(form).to_have_count(0)
        draft = p.locator(".kind-image.selected")
        expect(draft).to_contain_text("扩画底图")
        draft_id = draft.get_attribute("data-obj")
        expect(p.locator("#prompt")).to_have_value(re.compile("^向右延续"))
        expect(p.locator("#mode")).to_have_value("image.edit")
        p.locator(".primary-chip").get_by_text("1 个编辑区").wait_for()
        p.locator("#prompt").fill("画一艘船")
        self.action("request-preview")
        p.locator(".request-brief + details summary").click()
        request = json.loads(p.locator(".json-view").first.inner_text())
        self.assertEqual(request["prompt"], "画一艘船")
        self.assertIn("向右扩画", request["annotations"][0]["intent"])
        p.keyboard.press("Escape")
        self.action("run")
        result = p.locator(".kind-image.selected").filter(has=p.locator(".result-badge"))
        expect(result).to_have_count(1, timeout=16000)
        result_id = result.get_attribute("data-obj")
        # A generated image retains its edit regions for the next operation.
        # They must not be painted over the result during ordinary viewing.
        stored_region = result.locator(".annotation-layer rect")
        expect(stored_region).to_have_count(1)
        expect(stored_region).to_be_hidden()
        expect(result.locator(".annotation-indicator")).to_be_hidden()
        p.screenshot(path=str(OUT / "outpaint-result-clean.png"), animations="disabled")
        self.action("edit-image")
        expect(stored_region).to_be_visible()
        p.keyboard.press("Escape")
        expect(stored_region).to_be_hidden()
        self.action("image-inspector")
        self.action("selection-coverage")
        expect(result.locator(".selection-coverage")).to_be_visible()
        self.action("selection-coverage")
        expect(result.locator(".selection-coverage")).to_have_count(0)
        expect(stored_region).to_be_hidden()
        p.locator(f'[data-compare="{result_id}"]').click()
        expect(p.locator("#compare-stats")).to_have_text("158,400 个变化像素 · 633,600 个保护像素 · 0 个保护像素变化")
        expect(p.locator("#toast")).to_be_hidden()
        p.screenshot(path=str(OUT / "outpaint-compare.png"), animations="disabled")
        p.keyboard.press("Escape")
        expect(p.locator("#save-state")).to_have_text("本地保存")
        p.reload()
        expect(p.locator(f'[data-obj="{result_id}"] .result-badge')).to_be_visible()
        saved = self.backup()
        by_id = {obj["id"]: obj for obj in saved["objects"]}
        self.assertEqual(by_id["source"], next(obj for obj in original["objects"] if obj["id"] == "source"))
        self.assertEqual((by_id[result_id]["pixelWidth"], by_id[result_id]["pixelHeight"], by_id[result_id]["sourceId"]),
                         (1200, 660, draft_id))
        self.assert_original_pixels(by_id["source"]["src"], by_id[result_id]["src"])
        edge_matches = p.evaluate("""async src => {
            const image = new Image();
            image.src = src;
            await image.decode();
            const ctx = new OffscreenCanvas(1200,660).getContext('2d', {willReadFrequently:true});
            ctx.drawImage(image,0,0);
            const edge = ctx.getImageData(959,0,1,660).data;
            const farEdge = ctx.getImageData(1199,0,1,660).data;
            return edge.every((value,i) => value === farEdge[i]);
        }""", by_id[draft_id]["src"])
        self.assertTrue(edge_matches)

    def test_outpaint_directions_and_undo(self):
        self.start()
        p = self.page
        fresh_example(p)
        source = p.locator('[data-obj="source"]')
        count = p.locator(".kind-image").count()
        self.action("object-menu")
        p.locator('#context-menu [data-act="expand-image"]').click()
        form = p.locator("#expand-form")
        form.get_by_role("button", name="取消").click()
        expect(p.locator(".kind-image")).to_have_count(count)
        for side, amount, dimensions, offset, strip in [
            ("left", ".10", (1056, 660), (96, 0), (0, 0, 96, 660)),
            ("top", ".50", (960, 990), (0, 330), (0, 0, 960, 330)),
            ("bottom", "1", (960, 1320), (0, 0), (0, 660, 960, 660)),
        ]:
            with self.subTest(side=side):
                self.action("fit")
                source.click()
                self.action("expand-image")
                form.locator("[name=side]").select_option(side)
                form.locator("[name=amount]").select_option(amount)
                form.get_by_role("button", name="仅创建底图").click()
                expect(p.locator(".kind-image")).to_have_count(count + 1)
                draft_id = p.locator(".kind-image.selected").get_attribute("data-obj")
                draft = next(o for o in self.backup()["objects"] if o["id"] == draft_id)
                w, h = dimensions
                self.assertEqual((draft["pixelWidth"], draft["pixelHeight"]), dimensions)
                area, = draft["annotations"]
                self.assertEqual((area["type"], area["role"]), ("rect", "edit"))
                self.assertEqual(tuple(round(area[k] * dim) for k, dim in zip("xywh", (w,h,w,h))), strip)
                self.assert_original_pixels(source.locator(".image-body > img").first.get_attribute("src"), draft["src"], *offset)
                self.action("undo")
                expect(p.locator(".kind-image")).to_have_count(count)

    def test_readme(self):
        self.start()
        p = self.page
        fresh_example(p)
        original = self.backup()
        p.locator("#prompt").fill(PROMPT)
        self.action("request-preview")
        p.locator(".request-brief + details summary").click()
        request = json.loads(p.locator(".json-view").first.inner_text())
        self.assertEqual((request["operation"], request["sourceId"], request["model"]), ("image.edit", "source", "mock"))
        self.assertEqual([obj["id"] for obj in request["context"]], ["source"])
        self.assertEqual((request["prompt"], len(request["annotations"])), (PROMPT, 1))
        p.keyboard.press("Escape")
        self.action("run")
        result = p.locator(".canvas-object.selected").filter(has=p.locator(".result-badge"))
        expect(result).to_have_count(1, timeout=15000)
        result_id = result.get_attribute("data-obj")
        self.action("image-inspector")
        p.locator(f'[data-compare="{result_id}"]').click()
        expect(p.locator("#compare-stats")).to_contain_text(" 0 个保护像素变化")
        stats = p.locator("#compare-stats").inner_text()
        changed, protected, untouched_changes = [int(n.replace(",", "")) for n in re.findall(r"[\d,]+", stats)]
        self.assertGreater(changed, 0)
        self.assertGreater(protected, 0)
        self.assertEqual(untouched_changes, 0)
        print(stats, flush=True)
        expect(p.locator("#toast")).to_be_hidden()
        p.screenshot(path=str(OUT / "compare-1280.png"), animations="disabled")
        p.keyboard.press("Escape")
        self.action("undo")
        expect(p.locator(".result-badge")).to_have_count(0)
        expect(p.locator(".primary-chip")).to_contain_text("原始设计")
        self.action("redo")
        expect(p.locator(".result-badge")).to_have_count(1)
        expect(result).to_have_attribute("data-obj", result_id)
        exported = self.backup()
        source = lambda doc: next(o for o in doc["objects"] if o["id"] == "source")
        self.assertEqual(source(exported), source(original))
        job = exported["jobs"][-1]
        self.assertEqual((job["resultId"], job["status"], job["request"]["prompt"]), (result_id, "success", PROMPT))
        self.assertEqual(len(exported["objects"]), len(original["objects"]) + 1)
        p.locator("#project-input").set_input_files({
            "name": "roundtrip.canvas.json", "mimeType": "application/json", "buffer": json.dumps(exported).encode()
        })
        p.wait_for_function("old => sessionStorage.getItem('zeno:active-project') !== old", arg=exported["id"])
        p.reload()
        expect(p.locator(f'[data-obj="{result_id}"] .result-badge')).to_have_text("MOCK")
        p.set_viewport_size({"width": 1440, "height": 900})
        self.action("fit")
        p.screenshot(path=str(OUT / "roundtrip-1440.png"), animations="disabled")

    def test_startup_shortcuts(self):
        self.page.add_init_script("""{
            const fetchNow = window.fetch;
            const gate = new Promise(resolve => { window.resumeStartup = resolve; });
            window.fetch = async (...args) => {
                if (args[0] === '/api/workspace/projects') await gate;
                return fetchNow(...args);
            };
        }""")
        self.page.goto(self.url)
        expect(self.page.locator("#app")).to_have_attribute("inert", "")
        for key in ["Control+a", "Control+Enter", "Escape"]:
            self.page.keyboard.press(key)
        self.page.evaluate("window.resumeStartup()")
        expect(self.page.locator("#save-state")).to_have_text("本地保存")
        self.assertEqual(self.backup()["jobs"], [])

    def test_group_clipboard(self):
        self.start()
        p = self.page
        self.action("panel")
        p.locator('[data-focus="frame_ref"]').click()
        expect(p.locator('[data-obj="frame_ref"]')).to_have_class(re.compile(r"selected"))
        p.locator("#viewport").focus()
        # A browser DataTransfer isolates the clipboard from the machine running the test.
        p.evaluate("""() => {
            window.testClipboard = new DataTransfer();
            document.activeElement.dispatchEvent(new ClipboardEvent('copy',
                {bubbles:true, cancelable:true, clipboardData:window.testClipboard}));
        }""")
        p.evaluate("""() => document.activeElement.dispatchEvent(new ClipboardEvent('paste',
            {bubbles:true, cancelable:true, clipboardData:window.testClipboard}))""")
        copied = self.backup()
        self.assertEqual(len(copied["objects"]), 12)
        frame = next(o for o in copied["objects"] if o["title"] == "灵感参考 副本")
        self.assertEqual({o["kind"] for o in copied["objects"] if o.get("parent") == frame["id"]}, {"image", "text"})
        self.action("undo")
        expect(p.locator(".canvas-object")).to_have_count(9)
        p.locator("#viewport").focus()
        p.evaluate("""() => {
            const text = new DataTransfer();
            text.setData('text/plain', '其他应用的文字');
            document.activeElement.dispatchEvent(new ClipboardEvent('paste',
                {bubbles:true, cancelable:true, clipboardData:text}));
        }""")
        expect(p.locator(".canvas-object")).to_have_count(9)
        self.action("redo")
        expect(p.locator(".canvas-object")).to_have_count(12)

    def test_save_outage(self):
        self.start()
        p = self.page
        artwork = Path("assets/provider-samples/source.png")
        p.locator("#image-input").set_input_files(artwork)
        expect(p.locator(".canvas-object")).to_have_count(10)
        expect(p.locator("#save-state")).to_have_text("本地保存")
        self.action("media")
        p.locator("dialog [data-id=library] button").first.click()
        expect(p.locator("dialog [data-id=strip] button")).to_have_count(1)
        p.locator("dialog [data-action=close]").click()
        self.action("project-menu")
        p.locator("#rename").fill("断线时的工作稿")
        p.route("**/api/workspace/**", lambda route: route.abort("connectionrefused"))
        p.locator("#rename-form button").click()
        expect(p.locator("#save-state")).to_contain_text("保存失败")
        self.action("export")
        expect(p.get_by_role("dialog")).to_contain_text("动画与视频")
        canvas = self.backup("export-canvas-only")
        self.assertEqual(canvas["name"], "断线时的工作稿")
        self.assertEqual(len(canvas["objects"]), 10)
        imported = next(o for o in canvas["objects"] if o.get("title") == artwork.stem)
        self.assertEqual(base64.b64decode(imported["src"].split(",")[1]), artwork.read_bytes())
        p.set_viewport_size({"width": 826, "height": 713})
        expect(p.get_by_role("button", name="重试保存")).to_be_in_viewport()
        self.action("fit")
        expect(p.locator("#toast")).to_be_hidden()
        p.locator('[data-act="zoom-in"]').click(trial=True, timeout=1000)
        p.screenshot(path=str(OUT / "save-retry-826.png"), animations="disabled")
        p.unroute("**/api/workspace/**")
        p.get_by_role("button", name="重试保存").click()
        expect(p.locator("#save-state")).to_have_text("本地保存")
        p.reload()
        expect(p.locator("#project-name")).to_have_text("断线时的工作稿")
        with p.expect_download() as downloaded:
            self.action("export")
        self.assertTrue(downloaded.value.path().read_bytes().startswith(b"ZENO-BUNDLE/1\n"))
        self.action("media")
        expect(p.locator("dialog [data-id=strip] button")).to_have_count(1)

    def test_detached_draft(self):
        self.start()
        p = self.page
        self.action("project-menu")
        p.locator("#rename").fill("待找回的草稿")
        p.route("**/api/workspace/save", lambda route: route.abort("connectionrefused"))
        p.locator("#rename-form button").click()
        expect(p.locator("#save-state")).to_contain_text("保存失败")
        p.unroute("**/api/workspace/save")
        p.reload()
        expect(p.locator("#save-state")).to_have_text("只读恢复")
        expect(p.locator("#project-name")).to_have_text("待找回的草稿")
        self.action("project-menu")
        self.action("current-project")
        expect(p.locator("#project-name")).to_have_text("空间改造实验")
        p.reload()
        expect(p.locator("#project-name")).to_have_text("空间改造实验")
        self.action("project-menu")
        self.action("new-project")
        expect(p.locator("#empty-canvas")).to_be_visible()
        self.action("project-menu")
        p.locator("[data-recovery-draft]").filter(has_text="待找回的草稿").click()
        expect(p.locator("#project-name")).to_have_text("待找回的草稿")
        expect(p.locator("#save-state")).to_have_text("本地保存")
        expect(p.locator(".canvas-object")).to_have_count(9)

    def test_incomplete_drawing_import(self):
        self.start()
        p = self.page
        original = self.backup()
        arrow = {"id": "unfinished", "kind": "arrow", "x": 10, "y": 10, "w": 16, "h": 30, "points": []}
        legacy = {**original, "name": "带未完成箭头的旧稿", "objects": [*original["objects"], arrow]}
        p.locator("#project-input").set_input_files({
            "name": "unfinished.canvas.json", "mimeType": "application/json", "buffer": json.dumps(legacy).encode()
        })
        expect(p.locator("#project-name")).to_have_text(legacy["name"])
        p.reload()
        expect(p.locator('[data-obj="unfinished"]')).to_have_count(1)
        expect(p.locator('[data-obj="unfinished"] path')).to_have_count(0)
        current = self.backup()
        self.assertEqual(current["objects"], legacy["objects"])
        broken = {**current, "objects": [{**arrow, "points": [[1]]}]}
        p.locator("#project-input").set_input_files({
            "name": "invalid.canvas.json", "mimeType": "application/json", "buffer": json.dumps(broken).encode()
        })
        expect(p.locator("#toast")).to_contain_text("无效绘图路径")
        self.assertEqual(self.backup()["id"], current["id"])

    def test_brush_stays_active_between_strokes(self):
        self.start()
        p = self.page
        brush = p.get_by_role("button", name="画笔", exact=True)
        select = p.get_by_role("button", name="选择", exact=True)
        strokes = p.locator("#viewport .kind-stroke")
        brush.click()
        for count, path in enumerate([[(226, 208), (300, 154), (374, 208)],
                                      [(253, 210), (253, 280), (347, 280), (347, 210)]], start=1):
            p.mouse.move(*path[0])
            p.mouse.down()
            for point in path[1:]:
                p.mouse.move(*point, steps=6)
            p.mouse.up()
            expect(strokes).to_have_count(count)
            expect(brush).to_have_attribute("aria-pressed", "true")

        p.keyboard.press("Control+z")
        expect(strokes).to_have_count(1)
        p.keyboard.press("Control+Shift+z")
        expect(strokes).to_have_count(2)
        expect(brush).to_have_attribute("aria-pressed", "true")
        p.screenshot(path=str(OUT / "brush-stays-active.png"), animations="disabled")
        p.keyboard.press("Escape")
        expect(select).to_have_attribute("aria-pressed", "true")
        p.keyboard.press("p")
        expect(brush).to_have_attribute("aria-pressed", "true")
        p.keyboard.press("v")
        expect(select).to_have_attribute("aria-pressed", "true")

    def test_control_layout(self):
        self.start()
        p = self.page
        for width, height in [(1440, 900), (1280, 720), (1024, 768), (826, 713),
                              (740, 768), (390, 844), (320, 688)]:
            with self.subTest(width=width, height=height):
                p.set_viewport_size({"width": width, "height": height})
                self.action("fit")
                self.assertLessEqual(p.evaluate("document.documentElement.scrollWidth"), width)
                self.assertGreater(p.locator("#project-name").bounding_box()["width"], 40)
                controls = p.locator(".topbar button:visible, .topbar a:visible, .nav-controls button:enabled, "
                                     "#composer button:visible:enabled, #prompt, #mode, #model")
                for control in controls.all():
                    control.click(trial=True, timeout=1500)
                if width == 390:
                    p.screenshot(path=str(OUT / "controls-390.png"), animations="disabled")


if __name__ == "__main__":
    unittest.main(verbosity=2)
