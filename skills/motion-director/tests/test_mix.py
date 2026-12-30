"""用内存脉冲、临时噪声片和随包短音测试混音，不生成音乐。"""
import importlib.util
import json
import shutil
import subprocess
import sys
from unittest import skipUnless
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch

import numpy as np

spec = importlib.util.spec_from_file_location("mix", Path(__file__).resolve().parents[1] / "scripts" / "mix.py")
mix = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mix)


class TestMix(TestCase):
    def test_duck(self):
        voice = np.zeros((96031, 2), np.float32)
        voice[4800:48000] = .2
        curve = mix.duck_curve(voice, 9)
        self.assertEqual(curve.shape, (96031, 1))
        self.assertAlmostEqual(float(curve[24000, 0]), 10**(-9/20), places=4)
        self.assertGreater(curve[-1, 0], .9)
        with self.assertRaises(ValueError):
            mix.duck_curve(voice, 70)

    @skipUnless(shutil.which("ffmpeg"), "需要 FFmpeg")
    def test_denoise_alignment(self):
        voice = np.zeros((48007, 2), np.float32)
        voice[24000] = .5
        self.assertIs(mix.prepare_voice(voice, 0), voice)
        out = mix.prepare_voice(voice, 5)
        self.assertEqual(out.shape, voice.shape)
        self.assertEqual(int(np.argmax(out[:, 0])), 24000)

    def test_curve(self):
        # 半秒时应落在分贝中点，不能按波形振幅等分。末端必须淡到零。
        out = mix.bed(np.ones((96000, 2)), [[0, -20], [1, 0]], 96000)
        self.assertAlmostEqual(out[24000, 0], 10 ** (-10 / 20), places=5)
        self.assertEqual(out[-1, 0], 0)

    def test_bad_order(self):
        with self.assertRaises(ValueError):
            mix.bed(np.ones((48000, 2)), [[1, -10], [1, -12]], 48000)

    def test_short_loop(self):
        # 短音轨接缝后的时长仍以主干为准，静音段必须真正无声。
        out = mix.bed(np.ones((12000, 2)), [[0, -80], [1, -80]], 48000)
        self.assertEqual(out.shape, (48000, 2))
        self.assertFalse(out.any())

    def test_path(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / 'sounds').mkdir()
            (p / 'other.wav').touch()
            with self.assertRaises(ValueError):
                mix.child(p / 'sounds', '../other.wav')

    def test_preroll(self):
        # 模拟一个峰值在第 480 个样本的提示声，预滚 10ms。命中在第 5ms 时应从源中间开始。
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            s = p / 'public' / 'sounds'
            s.mkdir(parents=True)
            (p / 'public/source.mp4').touch()
            (s / 'tap.wav').touch()
            (s / 'manifest.json').write_text('{"sfx":[{"id":"tap","assetPath":"tap.wav","hitOffsetMs":10}]}')
            (p / 'audio.json').write_text('{"music":null,"hits":[{"id":"tap","at":0.005,"db":-12}]}')
            hit = np.zeros((600, 2))
            hit[480, :] = 1
            with patch.object(mix, 'samples', return_value=48000), patch.object(
                mix, 'meter', side_effect=[(-16, 0), 0]
            ), patch.object(mix, 'audio', side_effect=[np.zeros((48000, 2)), hit]):
                out, report = mix.mix(p, 48000)
            self.assertEqual(np.argmax(out[:, 0]), 240)
            self.assertEqual(report['hits'][0]['trimSamples'], 240)


    def test_resource_precedence(self):
        # 即使当前目录与目标项目没有共同父目录，也只能使用该项目或当前脚本自带的清单。
        with TemporaryDirectory(prefix='音效 优先级') as tmp:
            public = Path(tmp)/'public'
            local = public/'sounds'
            local.mkdir(parents=True)
            assets = mix.effects_root(public)
            manifest = json.loads((assets/'manifest.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['license'], 'CC0-1.0')
            self.assertNotIn('bgm', manifest)
            self.assertEqual({i['id'] for i in manifest['sfx']},
                             {'tick', 'click', 'whoosh', 'swoosh', 'pop', 'chime'})
            for item in manifest['sfx']:
                self.assertGreater(mix.child(assets, item['assetPath']).stat().st_size, 44)
            # 空清单也表示用户接管选择，不能静默换回默认素材。
            (local/'manifest.json').write_text('{"sfx":[]}', encoding='utf-8')
            self.assertEqual(mix.effects_root(public), local)

    @skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), '未安装 ffmpeg 或 ffprobe')
    def test_standalone_export(self):
        # 将脚本与资源真实拷到带中文空格的新目录，从另一个空目录启动，不依赖已有影片。
        # 低电平白噪声只用于检测混音链路，无法替代口播发音和主观听感验收。
        with TemporaryDirectory(prefix='混音 验证 ') as tmp:
            base = Path(tmp)
            package = base/'剪辑 工具'
            program = package/'scripts'/'mix.py'
            program.parent.mkdir(parents=True)
            shutil.copyfile(mix.__file__, program)
            shutil.copytree(Path(mix.__file__).resolve().parents[1]/'assets/sounds', package/'assets/sounds')
            cwd = base/'空 目录'
            cwd.mkdir()
            folder = base/'本期 工程'
            public = folder/'public'
            public.mkdir(parents=True)
            video = folder/'画面.mp4'
            source = public/'source.mp4'
            dest = folder/'输出'/'新 成片.mp4'
            subprocess.run([
                'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=size=64x64:rate=24:duration=2',
                '-f', 'lavfi', '-i', 'anoisesrc=sample_rate=48000:duration=2:amplitude=0.1:seed=42',
                '-c:v', 'mpeg4', '-c:a', 'aac', str(source),
            ], cwd=cwd, check=True)
            subprocess.run(['ffmpeg','-v','error','-i',str(source),'-an','-c:v','copy',str(video)],
                           cwd=cwd, check=True)
            args = [sys.executable, '-B', str(program), str(folder), str(video), str(dest)]
            def run():
                return subprocess.run(args, cwd=cwd, capture_output=True, text=True, encoding='utf-8')

            (folder/'audio.json').write_text('{"hits":[{"id":"click","at":0.8,"db":-14}]}',
                                             encoding='utf-8')
            res = run()
            self.assertEqual(res.returncode, 0, res.stderr)
            report = json.loads(res.stdout)
            self.assertEqual(report['hits'][0]['startSample'], round(0.788 * mix.RATE))
            self.assertEqual(mix.samples(dest), 2 * mix.RATE)
            self.assertLessEqual(report['dBTP'], -1)
            self.assertAlmostEqual(report['lufs'], -16, delta=.45)
            self.assertFalse(list(cwd.iterdir()))
            # 在同名成片上重跑必须失败，原文件不能被修改。
            original = dest.read_bytes()
            self.assertNotEqual(run().returncode, 0)
            self.assertEqual(dest.read_bytes(), original)


if __name__ == '__main__':
    main()
