import { it, expect } from "vitest";
import { suggestRough } from "../src/rough-plan";
import { detectSilenceAndRepeats } from "../../../apps/server/src/media/transcript-cleaner";
const words = detectSilenceAndRepeats([
  { wordId: "a", word: "再", startSec: 1.5, endSec: 2 },
  { wordId: "b", word: "再", startSec: 4, endSec: 5 },
]);
it("压缩前后和词间长静音，保留自然停顿及重复词供人工判断", () => {
  const keep = suggestRough(7, words, Array(700).fill(0));
  expect(keep).toEqual([
    { id: "k1", srcStartSec: 1.28, srcEndSec: 2.22 },
    { id: "k2", srcStartSec: 3.82, srcEndSec: 5.45 },
  ]);
});
it("有声音但缺转写的段落绝不能自动剪掉", () => {
  const peaks = Array(700).fill(0);
  for (const i of [80, 300, 610]) peaks[i] = 0.9;
  const full = [{ id: "k1", srcStartSec: 0, srcEndSec: 7 }];
  expect(suggestRough(7, words, peaks)).toEqual(full);
  expect(suggestRough(7, words, [])).toEqual(full);
  expect(suggestRough(7, [], peaks)).toEqual(full);
});
