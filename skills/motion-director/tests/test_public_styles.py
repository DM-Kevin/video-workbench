"""只用虚构卡和模拟响应，验证独立导演的联网边界与断网行为。"""
import base64
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

script = Path(__file__).resolve().parents[1] / "scripts" / "public_styles.py"
spec = importlib.util.spec_from_file_location("public_styles", script)
styles = importlib.util.module_from_spec(spec)
spec.loader.exec_module(styles)


def make_card(key, name="示意"):
    return json.dumps({
        "id": key, "name": name, "use": "比较", "tags": ["试讲"], "text": "保留参照",
        "guide": dict(layout="纸张", motion="滑动", rhythm="稍停", adapt="对账", avoid="遮挡")
    }, ensure_ascii=False).encode()


class PublicStylesTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        styles.BUNDLED = root / "examples"
        styles.BUNDLED.mkdir()
        styles.CACHE = root / "cache" / "snapshot.json"
        self.a = make_card("base")
        (styles.BUNDLED / "base.json").write_bytes(self.a)
        self.remote = {"base": self.a, "extra": make_card("extra", "新例")}
        self.calls = []

    def request(self, path, limit):
        self.calls.append(path)
        if path == styles.INDEX:
            return [{"name": key + ".json", "type": "file", "sha": styles.version(data),
                     "size": len(data), "download_url": "https://example.invalid/ignored"}
                    for key, data in self.remote.items()]
        for data in self.remote.values():
            if path == "/git/blobs/" + styles.version(data):
                return {"encoding": "base64", "content": base64.b64encode(data).decode()}
        self.fail("请求了目录以外的内容")

    def test_incremental_and_offline(self):
        with patch.object(styles, "request", self.request):
            self.assertEqual(styles.search(offline=True)["total"], 1)
            self.assertEqual(self.calls, [])
            self.assertEqual(styles.search("新例")["cards"][0]["id"], "extra")
            self.assertEqual(self.calls, [styles.INDEX, "/git/blobs/" + styles.version(self.remote["extra"])])
            self.calls.clear()
            self.assertEqual(styles.search("私有项目的关键词")["cards"], [])
            self.assertEqual(self.calls, [styles.INDEX])
            self.assertNotIn("私有项目", styles.CACHE.read_text())
            self.remote = {"extra": make_card("extra", "改版")}
            self.assertEqual(styles.search()["total"], 1)
            self.calls.clear()
            local = styles.search("extra", offline=True, full=True)
            self.assertEqual(local["cards"][0]["name"], "改版")
            self.assertIn("guide", local["cards"][0])
            self.assertEqual(local["total"], 1)
            self.assertEqual(self.calls, [])
            self.assertEqual((styles.BUNDLED / "base.json").read_bytes(), self.a)

    def test_failure_keeps_last_complete_snapshot(self):
        with patch.object(styles, "request", self.request):
            styles.search()
            before = styles.CACHE.read_bytes()
            for bad in (b"{}", make_card("mismatch"), b"x" * (styles.LIMIT + 1)):
                self.remote["extra"] = bad
                result = styles.search()
                self.assertTrue(result["warning"])
                self.assertEqual(result["total"], 2)
                self.assertEqual(styles.CACHE.read_bytes(), before)
        with patch.object(styles, "request", side_effect=TimeoutError()):
            self.assertEqual(styles.search()["source"], "本机公共缓存")
            styles.CACHE.write_bytes(b"{")
            self.assertEqual(styles.search()["source"], "随包精选")
            self.assertEqual(styles.search()["total"], 1)

    def test_reject_unsafe_entries_and_mismatched_version(self):
        for key in ("../outside", "bad/name", "hidden.py"):
            self.remote = {key: make_card(key)}
            with patch.object(styles, "request", self.request):
                self.assertTrue(styles.search()["warning"])
        self.assertEqual(self.calls, [styles.INDEX] * 3)
        self.remote = {"extra": make_card("extra", "原版")}
        index = self.request(styles.INDEX, 0)
        wrong = base64.b64encode(make_card("extra", "异版")).decode()
        with patch.object(styles, "request", side_effect=[index, {"content": wrong, "encoding": "base64"}]):
            self.assertEqual(styles.search()["source"], "随包精选")
        self.assertFalse(styles.CACHE.exists())

    def test_readonly_cache_does_not_block_online_use(self):
        with patch.object(styles, "request", self.request), patch.object(styles, "save", side_effect=PermissionError()):
            result = styles.search()
            self.assertEqual(result["total"], 2)
            self.assertIn("缓存", result["warning"])
            self.assertFalse(styles.CACHE.exists())
