"""Deterministic offline inputs for the legacy archive and large backup checks."""

import base64
import random
import struct
import zlib


def rgb_png(width, height, rows):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    header = struct.pack(">2I5B", width, height, 8, 2, 0, 0, 0)
    scanlines = b"".join(b"\0" + row for row in rows)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(scanlines)) + chunk(b"IEND", b"")


def write_backup_image(path):
    # Keep one unique asset large enough that 32 inlined instances exceed 100 MiB.
    random_bytes = random.Random(2048).randbytes
    pattern = bytes((51, 65, 53)) * 1536
    path.write_bytes(rgb_png(2048, 2048, (random_bytes(512 * 3) + pattern for _ in range(2048))))
    return path


def legacy_edit_project():
    width, height = 1280, 720
    edit = {"id":"region","type":"rect","x":.5,"y":.25,"w":.25,"h":.5,"intent":"仅更改按钮底色","referenceIds":[]}
    protect = {"id":"label","type":"rect","role":"protect","x":.5625,"y":.375,"w":.125,"h":.25}
    def rows(edited):
        background = bytes((28,32,28))
        button = bytes((159,208,92))
        change = bytes((218,117,80))
        for y in range(height):
            if not 200 <= y < 520:
                yield background * width
                continue
            left = change if edited and 220 <= y < 500 else button
            yield background*640 + left*80 + button*160 + left*80 + background*320
    def image(ident, title, edited):
        bytes_png = rgb_png(width,height,rows(edited))
        return {"id":ident,"title":title,"kind":"image","x":40,"y":100,"w":560,"h":315,
                "pixelWidth":width,"pixelHeight":height,"annotations":[edit,protect],
                "src":"data:image/png;base64,"+base64.b64encode(bytes_png).decode("ascii")}
    source=image("source","离线审批界面",False)
    result={**image("archived-edit","离线旧版编辑结果",True),"sourceId":"source","inheritedEdit":True}
    request={"version":1,"id":"req_archive-fixture","operation":"image.edit","model":"seedream-4",
             "prompt":"仅更改按钮底色","sourceId":"source","referenceIds":[],"annotations":[edit,protect],
             "context":[{"id":"source","title":source["title"],"kind":"image","pixelWidth":width,"pixelHeight":height}],
             "output":{"ratio":"auto","count":1},"createdAt":0}
    return {"version":1,"id":"legacy-ui-fixture","name":"离线旧版审批界面项目","objects":[result],
            "versions":{"source":source,"archived-edit":result},"relations":[],
            "jobs":[{"id":"job_archive-fixture","request":request,"resultId":"archived-edit","status":"success"}],
            "settings":{"workspace":{"activeSource":"archived-edit","targetPinned":True}}}
