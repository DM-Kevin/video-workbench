import type { CaptionBlock } from "./timeline";
export function computeBeatFrames(
  bpm: number,
  offset: number,
  total: number,
  fps: number,
) {
  if (!(bpm > 0 && bpm <= 400 && fps > 0 && offset >= 0))
    throw Error("节拍参数非法");
  const frames: number[] = [];
  for (let i = 0; ; i++) {
    const frame = Math.round((offset + (i * 60) / bpm) * fps);
    if (frame >= total) return frames;
    frames.push(frame);
  }
}
export const measureDisplayChars = (text: string) =>
  [...text].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 55 : 100), 0) / 100;
export function groupWordsToCaptions(words: CaptionBlock["words"], max = 14) {
  const out: CaptionBlock[] = [];
  // 超长单词也按字符切开并分摊时间，保留原词锚点方便追溯。
  for (const w of words) {
    let rest = [...w.word],
      start = w.startFrame;
    while (rest.length) {
      let word = "";
      while (
        rest.length &&
        measureDisplayChars(word + rest[0]) <= Math.max(1, Math.min(max, 14))
      )
        word += rest.shift();
      let c = out.at(-1);
      if (
        !c ||
        measureDisplayChars(c.text + word) > Math.min(max, 14) ||
        start - c.endFrame >= 9 ||
        /[，。！？；,.!?]$/.test(c.text)
      ) {
        c = {
          id: "c" + out.length,
          startFrame: start,
          endFrame: start,
          text: "",
          highlightWords: [],
          words: [],
          anchorWordIds: [],
        };
        out.push(c);
      }
      const end = Math.max(
        start + 1,
        Math.round(
          w.endFrame -
            (rest.length * (w.endFrame - w.startFrame)) / [...w.word].length,
        ),
      );
      c.text += word;
      c.words.push({ ...w, word, startFrame: start, endFrame: end });
      c.anchorWordIds!.push(w.wordId);
      c.endFrame = end;
      start = end;
    }
  }
  return out;
}

/**
 * 内置 CC0 音效的真实听觉攻击点偏移（毫秒），与 assets/audio/manifest.json 保持一致。
 * 原因：音效波形的主能量冲击点通常滞后于文件 0ms 起音铺垫，提前预滚才能让听觉落点与画面切镜帧对齐。
 */
export const SFX_HIT_OFFSET_MS = {
  whoosh: 65,
  pop: 18,
  click: 12,
  chime: 25,
  swoosh: 55,
  tick: 10,
} as const;

/**
 * 根据目标画面命中帧与音效攻击点偏移，计算 Remotion Sequence 的起播帧与截头帧数。
 * 边界：当目标帧太靠近视频开头时，fromFrame 钳制为 0 并通过 trimStartFrames 裁掉多余片头，避免负帧报错。
 */
export function calcSfxPlacement(
  targetFrame: number,
  hitOffsetMs: number,
  fps: number,
) {
  const leadFrames = Math.max(0, Math.round((hitOffsetMs / 1000) * fps));
  const rawFrom = targetFrame - leadFrames;
  if (rawFrom >= 0) {
    return { fromFrame: rawFrom, trimStartFrames: 0 };
  }
  return { fromFrame: 0, trimStartFrames: -rawFrom };
}
