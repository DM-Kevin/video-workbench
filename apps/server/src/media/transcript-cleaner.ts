import type { WordToken } from "./whisper";
import type { CutSegment, CaptionBlock } from "@workbench/schema";
export type RawTranscriptItem = WordToken & {
  suggestedCut: boolean;
  reason?: "silence" | "repeat_stumble";
};
export function detectSilenceAndRepeats(words: WordToken[], threshold = 0.65) {
  const repeated = new Set<number>();
  const items: RawTranscriptItem[] = [];
  words.forEach((w, i) => {
    const prev = words[i - 1]?.endSec ?? 0;
    if (w.startSec - prev >= threshold)
      items.push({
        wordId: "gap" + i,
        word: "静音",
        startSec: prev,
        endSec: w.startSec,
        suggestedCut: true,
        reason: "silence",
      });
    let repeat = false;
    for (let n = 1; n <= Math.min(12, i, words.length - i); n++)
      if (
        words.slice(i, i + n).every((v, j) => v.word === words[i - n + j].word)
      ) {
        repeat = true;
        for (let j = 0; j < n; j++) repeated.add(i + j);
      }
    repeat ||= repeated.has(i);
    items.push({
      ...w,
      suggestedCut: repeat,
      reason: repeat ? "repeat_stumble" : undefined,
    });
  });
  return items;
}
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const x of a) {
    const next = [row[0] + 1];
    [...b].forEach((y, j) =>
      next.push(
        Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(x !== y)),
      ),
    );
    row = next;
  }
  return row[b.length];
}
export function alignScriptTerms(words: WordToken[], script = "") {
  const terms = script.match(/[A-Za-z][A-Za-z0-9-]+/g) ?? [];
  return words.map((w) => {
    const key = w.word
      .trim()
      .toLowerCase()
      .replace(/^[给吉]特哈布$/, "github")
      .replace(/^remoshun$/, "remotion");
    const match = terms
      .map((t) => ({ t, d: distance(key, t.toLowerCase()) }))
      .sort((a, b) => a.d - b.d)[0];
    return match && match.d <= Math.floor(key.length / 4)
      ? { ...w, word: match.t }
      : w;
  });
}
export type AlignedWordToken = CaptionBlock["words"][number];
export function remapWordsToCutTimeline(
  words: WordToken[],
  segments: CutSegment[],
  fps = 30,
): AlignedWordToken[] {
  return segments.flatMap((s) =>
    words
      .filter((w) => w.startSec >= s.srcStartSec && w.startSec < s.srcEndSec)
      .map((w) => {
        const frame = (t: number) =>
          s.outStartFrame + Math.round((t - s.srcStartSec) * fps);
        const startFrame = Math.min(s.outEndFrame - 1, frame(w.startSec));
        return {
          wordId: w.wordId,
          word: w.word,
          startFrame,
          endFrame: Math.min(
            s.outEndFrame,
            Math.max(startFrame + 1, frame(w.endSec)),
          ),
        };
      }),
  );
}
