import type { Keep } from "../../../apps/server/src/media/ffmpeg";
import type { RawTranscriptItem } from "../../../apps/server/src/media/transcript-cleaner";

// 逐字稿没有词不代表没声音。交叉检查原片波形，避免把漏识别的人名、换人说话或有意强调当成静音。
// 波形分桶若太稀或存在明显的声音，一律留下给 Agent 复听，不能单靠 ASR 的时间戳删内容。
export function suggestRough(
  duration: number,
  words: RawTranscriptItem[],
  peaks: number[],
) {
  const keep: Keep[] = [];
  let start = 0;
  function quiet(a: number, b: number) {
    const i = Math.floor((peaks.length * a) / duration),
      j = Math.ceil((peaks.length * b) / duration);
    const sample = peaks.slice(i, j);
    return sample.length > 1 && sample.every((v) => v <= 0.18);
  }
  function add(end: number) {
    if (end > start)
      keep.push({
        id: "k" + (keep.length + 1),
        srcStartSec: start,
        srcEndSec: end,
      });
  }
  for (const w of words) {
    if (
      w.reason !== "silence" ||
      w.endSec - w.startSec < 1.1 ||
      w.endSec >= duration - 0.08
    )
      continue;
    if (w.startSec === 0 && start === 0) {
      if (quiet(0, w.endSec - 0.22)) start = w.endSec - 0.22;
    } else if (
      w.startSec > start + 0.12 &&
      quiet(w.startSec + 0.22, w.endSec - 0.18)
    ) {
      add(w.startSec + 0.22);
      start = w.endSec - 0.18;
    }
  }
  const last = words.at(-1)?.endSec;
  // 收尾保留 450 毫秒，若后半段还有人声则留给导演决定。
  add(
    last !== undefined &&
      last > start &&
      duration - last > 1.25 &&
      quiet(last + 0.45, duration)
      ? last + 0.45
      : duration,
  );
  return keep;
}
