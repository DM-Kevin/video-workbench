"""用随机噪声和数值数组验证时差估计，不使用用户媒体。"""
import importlib.util
from pathlib import Path
from unittest import TestCase, main

import numpy as np

spec = importlib.util.spec_from_file_location("voice_check", Path(__file__).resolve().parents[1] / "scripts" / "voice_check.py")
vc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vc)


class TestTiming(TestCase):
    def test_delays(self):
        # 一条非周期信号改变音量，叠另一层干扰，并分别向前或向后滑动。
        rng = np.random.default_rng(75)
        base = rng.normal(0, .2, 4800)
        for d in (-216, 0, 304):
            final = rng.normal(0, .03, len(base)+2560)
            final[1280+d:1280+d+len(base)] += base * .6
            self.assertEqual(vc.compare(base, final, 1280)["offsetMs"], d / 8)

    def test_unreliable(self):
        rng = np.random.default_rng(12)
        final = rng.normal(0, .03, 8000)
        self.assertIsNone(vc.compare(np.zeros(4800), final, 1280)["offsetMs"])
        self.assertIsNone(vc.compare(rng.normal(size=4800), final, 1280)["offsetMs"])
        self.assertIsNone(vc.compare(final, final, 1280)["offsetMs"])
        wave = np.tile(rng.normal(size=80), 100)
        self.assertIsNone(vc.compare(wave[:4000], wave, 1280)["offsetMs"])


if __name__ == "__main__":
    main()
