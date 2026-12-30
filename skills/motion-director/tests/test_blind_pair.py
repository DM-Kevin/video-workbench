"""用两个合成无声片验证匿名编号、去标题和原文件保护。"""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

tool = Path(__file__).resolve().parents[1] / "scripts" / "blind_pair.py"


class PairTest(unittest.TestCase):
    def test_pair(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            inputs = [root / "有规则.mp4", root / "自由.mp4"]
            for path, color in zip(inputs, ("red", "blue")):
                subprocess.run([
                    "ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                    f"color={color}:s=64x48:d=0.2", "-metadata", "title=hidden-title", str(path)
                ], check=True)
            before = [p.read_bytes() for p in inputs]
            out = root / "对照"
            cmd = [sys.executable, str(tool), *map(str, inputs), str(out)]
            subprocess.run(cmd, check=True)
            key = (out / "揭晓.txt").read_text(encoding="utf-8")
            order = [int(line[-1]) - 1 for line in key.splitlines()]
            self.assertEqual(sorted(order), [0, 1])
            self.assertEqual(sorted(p.name for p in (out / "看片").iterdir()), ["A.mp4", "B.mp4"])
            def pixels(p):
                return subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(p), "-f", "hash", "-"])
            for label, index in zip("AB", order):
                clip = out / "看片" / (label + ".mp4")
                self.assertEqual(pixels(clip), pixels(inputs[index]))
                self.assertNotIn(b"hidden-title", clip.read_bytes())
            self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            self.assertEqual(before, [p.read_bytes() for p in inputs])
