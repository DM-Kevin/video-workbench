"""验证范围替换只接收同长度的画面，且保留原声。"""
import hashlib
import importlib.util
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from unittest import TestCase, skipUnless

spec = importlib.util.spec_from_file_location("local_cut", Path(__file__).resolve().parents[1] / "scripts" / "local_cut.py")
local_cut = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local_cut)


@skipUnless(shutil.which("ffprobe") and shutil.which("ffmpeg"), "需要 FFmpeg")
class LocalCutTest(TestCase):
    def test_range_and_audio(self):
        def audio(path):
            raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, '-map', '0:a:0',
                                           '-c:a', 'copy', '-f', 'adts', '-'])
            return hashlib.sha256(raw).digest()
        with TemporaryDirectory() as temp:
            folder = Path(temp)
            base, part, output = [folder / name for name in ('原片.mp4', '预览.mp4', '合成.mp4')]
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=d=2:s=128x72:r=25',
                            '-f', 'lavfi', '-i', 'sine=d=2', '-c:v', 'libx264', '-c:a', 'aac', base], check=True)
            self.assertEqual(local_cut.render(base, .2, .6, part)['outputFrames'], 10)
            with self.assertRaises(ValueError):
                local_cut.render(base, .2, .8, output, part)
            self.assertFalse(output.exists())
            stats = local_cut.render(base, .2, .6, output, part)
            self.assertEqual(stats['outputFrames'], 50)
            self.assertEqual(audio(base), audio(output))
            with self.assertRaises(ValueError):
                local_cut.render(base, .2, .6, output, part)
