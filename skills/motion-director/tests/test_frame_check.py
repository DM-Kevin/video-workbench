"""确认能检出局部图层短暂消失，且不会把一次持续硬切报成闪回。"""
from pathlib import Path
import importlib.util
import unittest
import numpy as np

spec = importlib.util.spec_from_file_location('frame_check', Path(__file__).resolve().parents[1]/'scripts/frame_check.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class Frames(unittest.TestCase):
    def setUp(self):
        self.good = np.full((16, 16), 255, dtype=np.uint8)
        self.bad = self.good.copy()
        self.bad[-4:, :4] = 40

    def test_lower_corner(self):
        for n in (1, 4, 6):
            hit, = module.candidates([self.good]+[self.bad]*n+[self.good])['candidates']
            self.assertEqual((hit['start'], hit['end'], hit['row'], hit['column']), (1, n, 4, 1))

    def test_cut_and_hold(self):
        self.assertEqual(module.candidates([self.good]*4+[self.bad]*8+[self.good]*2)['candidates'], [])

    def test_empty(self):
        with self.assertRaises(ValueError):
            module.candidates([])
