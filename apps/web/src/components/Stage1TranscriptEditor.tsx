import React, { useState, useEffect } from "react";
import type { RawTranscriptItem } from "../../../server/src/media/transcript-cleaner";
import type { Keep } from "../../../server/src/media/ffmpeg";
export function Stage1TranscriptEditor({
  words,
  onLock,
  onTranscribe,
  script = "",
  duration = 0,
}: {
  words: RawTranscriptItem[];
  onLock: (k: Keep[]) => void;
  onTranscribe: (s: string) => void;
  script?: string;
  duration?: number;
}) {
  const [cut, mark] = useState(new Set<string>()),
    // 空字符串可能是用户主动清空的草稿。只有未操作过的输入框才跟随服务端晚到的原稿。
    [draft, set] = useState<string>();
  const text = draft ?? script;
  useEffect(() => {
    mark(new Set(words.filter((w) => w.suggestedCut).map((w) => w.wordId)));
  }, [words]);
  function lock() {
    const segments: Keep[] = [];
    function add(a: number, b: number) {
      if (b > a)
        segments.push({
          id: "k" + segments.length,
          srcStartSec: a,
          srcEndSec: b,
        });
    }
    let cursor = 0;
    for (const w of words)
      if (cut.has(w.wordId)) {
        add(cursor, w.startSec);
        cursor = Math.max(cursor, w.endSec);
      }
    add(cursor, duration || words.at(-1)?.endSec || 0);
    if (segments.length) onLock(segments);
    else alert("至少保留一段");
  }
  return (
    <>
      <h2>逐字稿粗剪</h2>
      <textarea
        value={text}
        onChange={(e) => set(e.target.value)}
        placeholder="粘贴原稿，校正专有名词"
      />
      <button onClick={() => onTranscribe(text)}>开始转写</button>
      <p>点击词块切换删留 · 橙色为建议删除</p>
      {words.map((w) => (
        <button
          title={
            w.reason === "silence"
              ? "静音"
              : w.reason
                ? "重复卡壳"
                : String(w.startSec)
          }
          key={w.wordId}
          className={
            (cut.has(w.wordId) ? "cut " : "") + (w.reason ? "suggest" : "")
          }
          onClick={() => {
            const next = new Set(cut);
            if (!next.delete(w.wordId)) next.add(w.wordId);
            mark(next);
          }}
        >
          {w.word}
        </button>
      ))}
      <div>
        <button className="active" onClick={lock}>
          锁定粗剪
        </button>
      </div>
    </>
  );
}
