"""Regenerate the fixed PNG inputs with the same Chromium Canvas path used by Zeno."""
import hashlib
import json
import os
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


url = os.environ.get("CANVAS_URL", "http://127.0.0.1:4173/")
assert urlparse(url).hostname in {"127.0.0.1", "localhost"}
output = Path("assets/provider-samples")
output.mkdir(exist_ok=True)
launch = {"headless": True}
if os.environ.get("CHROMIUM_PATH"):
    launch["executable_path"] = os.environ["CHROMIUM_PATH"]

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(**launch)
    page = browser.new_page()
    page.goto(url)
    images = page.evaluate("""async () => {
      const {loadImage} = await import('/src/visual.js');
      const {providerMask, transportAsset, fitTransport} = await import('/src/remote.js');
      const {pixelCanvas, selectionMask} = await import('/src/precision.js');
      const {editSample} = await import('/src/provider-samples.js');
      const source = await loadImage('/assets/studio-original.svg');
      const {pixelWidth:w,pixelHeight:h} = editSample.source;
      const canvas = pixelCanvas(w,h);
      canvas.getContext('2d').drawImage(source,0,0,w,h);
      const pixels = await loadImage(canvas.toDataURL('image/png'));
      const outputs = {'source.png':canvas.toDataURL('image/png')};
      for (const size of [1024,2048]) {
        const fit = fitTransport(w,h,size,size);
        outputs['source-'+size+'.png'] = transportAsset(pixels,fit).toDataURL('image/png');
        if (size === 1024) outputs['mask-'+size+'.png'] =
          providerMask(selectionMask(editSample.annotations,w,h),fit).toDataURL('image/png');
      }
      return outputs;
    }""")
    browser.close()

import base64

manifest = {}
for name, data in images.items():
    content = base64.b64decode(data.split(",", 1)[1])
    (output / name).write_bytes(content)
    manifest[name] = hashlib.sha256(content).hexdigest()
(output / "manifest.json").write_text(json.dumps({"version": 1, "sha256": manifest}, indent=2) + "\n", encoding="utf-8")
