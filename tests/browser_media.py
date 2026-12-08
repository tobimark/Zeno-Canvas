"""Offline Chrome exercise for the media module. CANVAS_URL can point at an integrated server."""
import functools
import http.server
import os
import struct
import threading
import zipfile
import zlib
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

OUT = Path(os.environ.get("ZENO_MEDIA_OUTPUT", "test-results/media"))
OUT.mkdir(parents=True, exist_ok=True)
URL = os.environ.get("CANVAS_URL")
if not URL:
    class Handler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path == '/':
                self.send_response(200)
                self.send_header('Content-type', 'text/html; charset=utf-8')
                self.end_headers()
                self.wfile.write(b'<!doctype html><link rel="stylesheet" href="/src/styles.css"><body>')
            elif self.path.startswith('/src/') or self.path.startswith('/assets/'):
                super().do_GET()
            else:
                self.send_error(404)
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    URL = f'http://127.0.0.1:{server.server_port}/'


def fixture(n):
    def part(key, data):
        return struct.pack('>I', len(data)) + key + data + struct.pack('>I', zlib.crc32(key + data))
    stream = b''.join(b'\0' + bytes((i * (row+7) ^ n * 71 ^ (i >> 3)) & 255 for i in range(768)) for row in range(144))
    data = b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>2I5B', 256, 144, 8, 2, 0, 0, 0))
    return {'name': f'frame-{n}.png', 'mimeType': 'image/png', 'buffer': data + part(b'IDAT', zlib.compress(stream)) + part(b'IEND', b'')}


with sync_playwright() as runtime:
    options = {'headless': True}
    if os.getenv('CHROMIUM_PATH'):
        options['executable_path'] = os.environ['CHROMIUM_PATH']
    browser = runtime.chromium.launch(**options)
    page = browser.new_page(viewport={'width': 1280, 'height': 720}, accept_downloads=True)
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    dialog = page.locator('dialog.zeno-media')
    el = lambda name: dialog.locator(f'[data-id="{name}"]')
    act = lambda name: dialog.locator(f'[data-action="{name}"]').click()

    def opened(project):
        page.goto(URL)
        page.add_style_tag(url='/src/media.css')
        page.evaluate("""async id => {
          const { openMedia } = await import('/src/media.js');
          void openMedia({projectId:id,images:[{title:'空间概念',src:'/assets/studio-original.svg'}],
            onImport:async files=>window.received=files[0].name});
        }""", project)
        expect(el('status')).to_contain_text('按项目')

    def save(name):
        with page.expect_download() as downloaded:
            act(name)
        path = OUT / downloaded.value.suggested_filename
        downloaded.value.save_as(path)
        assert path.stat().st_size > 30
        return path

    def load(items):
        el('files').set_input_files(items)
        expect(el('status')).to_contain_text('媒体已保存')

    opened('one')
    el('library').locator('button').first.click()
    expect(el('counter')).to_have_text('1 / 1')
    act('remove')
    expect(el('empty')).to_be_visible()
    load([fixture(i) for i in range(5)])
    act('duplicate')
    act('right')
    expect(el('counter')).to_have_text('3 / 6')
    act('left')
    act('remove')
    expect(el('counter')).to_have_text('2 / 5')
    el('fps').fill('6')
    el('fps').press('Enter')
    el('fps').blur()
    expect(el('duration')).to_contain_text('0.83')
    act('play')
    expect(el('counter')).not_to_have_text('2 / 5')
    act('play')
    page.screenshot(path=str(OUT / 'sequence.png'))
    backup = save('backup')
    gif = save('export')
    assert gif.read_bytes()[:6] == b'GIF89a'
    el('format').select_option('zip')
    archive = save('export')
    with zipfile.ZipFile(archive) as z:
        assert len(z.namelist()) == 5 and z.testzip() is None
        assert z.read('frame-0001.png').startswith(b'\x89PNG')
    el('format').select_option('webm')
    webm = save('export')
    assert webm.read_bytes()[:4] == b'\x1aE\xdf\xa3'
    opened('one')
    expect(el('duration')).to_contain_text('0.83')
    expect(el('strip').locator('button')).to_have_count(5)
    opened('two')
    expect(el('empty')).to_be_visible()
    load(str(gif))
    act('split')
    expect(el('strip').locator('button')).to_have_count(5)
    expect(el('duration')).to_contain_text('0.83')
    load(str(webm))
    expect(el('player')).to_be_visible()
    el('player').evaluate('(v)=>v.play()')
    page.wait_for_function('document.querySelector("dialog video").currentTime>0')
    page.screenshot(path=str(OUT / 'video.png'))
    act('capture')
    expect(el('counter')).to_have_text('6 / 6')
    save('download')
    el('archive').set_input_files(str(backup))
    expect(el('counter')).to_have_text('1 / 5')
    assert not el('clips').locator('button').count()
    damaged = bytearray(backup.read_bytes())
    damaged[-1] ^= 1
    el('archive').set_input_files({'name': 'damaged.zenomedia','mimeType':'application/octet-stream','buffer': bytes(damaged)})
    expect(el('status')).to_contain_text('校验失败')
    expect(el('counter')).to_have_text('1 / 5')
    act('canvas')
    expect(dialog).to_have_count(0)
    assert page.evaluate('window.received') == 'frame-0.png'
    page.evaluate("""async bytes=>{
      const {saveGeneratedVideo}=await import('/src/media.js');
      const file=new File([new Uint8Array(bytes)],'test.webm',{type:'video/webm'});
      await saveGeneratedVideo('two',file,'req_1');
      await saveGeneratedVideo('two',file,'req_1');
    }""", list(webm.read_bytes()))
    opened('two')
    expect(el('clips').locator('button')).to_have_count(1)
    expect(el('strip').locator('button')).to_have_count(5)
    page.keyboard.press('Escape')
    expect(dialog).to_have_count(0)
    assert not errors, errors
    print('Chrome media PASS', browser.version, {p.name:p.stat().st_size for p in (backup,gif,archive,webm)})
    browser.close()
