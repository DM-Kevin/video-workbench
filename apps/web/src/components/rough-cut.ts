import type { Keep } from "../../../server/src/media/ffmpeg";
import type { RawTranscriptItem } from "../../../server/src/media/transcript-cleaner";

export type Span = Pick<RawTranscriptItem, "startSec" | "endSec">;

// 全部编辑都围绕原片的秒数，直到明确锁剪才交给后端映射到输出帧。
// 使用半开区间，刚好落在词边界时只命中右边的词。
export function clockTime(seconds: number, precise = false) {
  const ticks = Math.floor(Math.max(0, seconds) * 100 + 1e-6);
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    two(Math.floor(ticks / 6000)) +
    ":" +
    two(Math.floor(ticks / 100) % 60) +
    (precise ? "." + two(ticks % 100) : "")
  );
}

export function mergeSpans(input: Span[]): Span[] {
  const result: Span[] = [];
  for (const { startSec, endSec } of [...input].sort(
    (a, b) => a.startSec - b.startSec,
  )) {
    if (endSec <= startSec) continue;
    const last = result.at(-1);
    if (last && startSec <= last.endSec + 1e-6)
      last.endSec = Math.max(last.endSec, endSec);
    else result.push({ startSec, endSec });
  }
  return result;
}

// 取消建议时只从原有删段里减掉建议所占区间。即使手选词贴着建议词，也保留手选的部分。
export function subtractSpans(input: Span[], remove: Span[]) {
  const cuts = mergeSpans(remove);
  const result: Span[] = [];
  for (const { startSec, endSec } of input) {
    let cursor = startSec;
    for (const c of cuts) {
      if (c.startSec >= endSec) break;
      if (c.endSec <= cursor) continue;
      if (cursor < c.startSec)
        result.push({ startSec: cursor, endSec: c.startSec });
      cursor = Math.max(cursor, c.endSec);
    }
    if (cursor < endSec) result.push({ startSec: cursor, endSec });
  }
  return result;
}
export function gaps(duration: number, keep: Keep[]) {
  return keep.length
    ? subtractSpans(
        [{ startSec: 0, endSec: duration }],
        keep.map((s) => ({ startSec: s.srcStartSec, endSec: s.srcEndSec })),
      )
    : [];
}
export function keptSpans(duration: number, removed: Span[]): Keep[] {
  return subtractSpans([{ startSec: 0, endSec: duration }], removed).map(
    (s, i) => ({
      id: "k" + i,
      srcStartSec: s.startSec,
      srcEndSec: s.endSec,
    }),
  );
}
export function contains(spans: Span[], w: Span) {
  const middle = (w.startSec + w.endSec) / 2;
  return spans.some((s) => s.startSec <= middle && s.endSec > middle);
}

// 旧 Whisper 英文分词偶尔在同一时刻给出多个词，其中有的时长为零。
// 它们无法单独切走，合并显示为同一可剪区间，与锁剪时按起点映射词表的规则一致。
export function playableWords(words: RawTranscriptItem[]) {
  const result: RawTranscriptItem[] = [];
  for (const w of words) {
    const last = result.at(-1);
    if (last && last.startSec === w.startSec) {
      result[result.length - 1] = {
        ...last,
        word: last.word + w.word,
        endSec: Math.max(last.endSec, w.endSec),
        suggestedCut: last.suggestedCut || w.suggestedCut,
        reason: last.reason ?? w.reason,
      };
    } else result.push(w);
  }
  return result;
}

// 标签页中只存删段的起止时间，不复制原稿或音频。锁剪版本和项目共同隔离草稿。
export function readCuts(key?: string): Span[] | undefined {
  if (!key) return;
  try {
    const data = JSON.parse(sessionStorage.getItem("rough:" + key) ?? "null");
    if (
      Array.isArray(data) &&
      data.every(
        (s) =>
          Number.isFinite(s?.startSec) &&
          Number.isFinite(s?.endSec) &&
          s.startSec >= 0 &&
          s.endSec > s.startSec,
      )
    )
      return mergeSpans(data);
  } catch {
    /* 禁用浏览器存储时仍可在当前编辑器中操作。 */
  }
}
