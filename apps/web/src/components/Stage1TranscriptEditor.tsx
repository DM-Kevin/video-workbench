import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import type { RawTranscriptItem } from "../../../server/src/media/transcript-cleaner";
import type { Keep } from "../../../server/src/media/ffmpeg";
import type { TranscriptionStatus } from "../../../server/src/media/whisper";

import { RoughTimeline } from "./RoughTimeline";
import {
  clockTime,
  contains,
  gaps,
  keptSpans,
  mergeSpans,
  playableWords,
  readCuts,
  subtractSpans,
  type Span,
} from "./rough-cut";
import "./rough-cut.css";

type Engine = NonNullable<TranscriptionStatus["engine"]>;
const engines = { tinyasr: "TinyASR", whisper: "Whisper" };

function TranscriptionProgress({ status }: { status: TranscriptionStatus }) {
  const [now, tick] = useState(Date.now);
  const { phase, percent, startedAt, error } = status;
  useEffect(() => {
    if (!startedAt || error) return;
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt, error]);
  if (error)
    return (
      <p role="alert" style={{ color: "#ffb979" }}>
        转写失败 · {error}
      </p>
    );
  const label =
    {
      extract: "正在提取音频",
      prepare: "正在准备语音模型",
      download: "正在下载语音模型",
      recognize: "正在识别语音",
      save: "正在整理逐字稿",
      failed: "转写失败",
    }[phase] ?? "正在转写";
  const seconds = startedAt
    ? Math.max(0, Math.floor((now - startedAt) / 1000))
    : 0;
  // 首段推理可能耗时较长。没有实际进度时用不定进度条和计时，避免假进度和长时间的 0%。
  return (
    <aside>
      <div role="status">
        {status.engine && engines[status.engine] + " · "}
        {label}
        {percent ? " · " + percent + "%" : "…"}
      </div>
      <progress
        aria-label={label}
        max={100}
        value={percent || undefined}
        style={{ width: "100%", accentColor: "var(--sky)" }}
      />
      <small>
        {startedAt && (
          <>
            已用 {Math.floor(seconds / 60)}:
            {String(seconds % 60).padStart(2, "0")} ·{" "}
          </>
        )}
        请保留镜序启动窗口
      </small>
    </aside>
  );
}

// 播放时只重绘当前词变化的段落。时间戳按钮只负责定位，词按钮才会切换删留。
const WordRow = React.memo(function WordRow({
  row,
  selected,
  active,
  busy,
  seek,
  toggle,
}: {
  row: RawTranscriptItem[];
  selected: Set<string>;
  active?: string;
  busy: boolean;
  seek: (s: number) => void;
  toggle: (w: RawTranscriptItem) => void;
}) {
  return (
    <div className="rough-row">
      <button
        className="rough-stamp"
        title="定位到本段"
        onClick={() => seek(row[0].startSec)}
      >
        {clockTime(row[0].startSec)}
      </button>
      <div>
        {row.map((w) => {
          const reason =
            w.reason === "silence" ? "静音" : w.reason ? "重复卡壳" : "";
          return (
            <button
              key={w.wordId}
              data-token={w.wordId}
              aria-pressed={selected.has(w.wordId)}
              aria-current={active === w.wordId ? "true" : undefined}
              className={"rough-word" + (w.suggestedCut ? " suggest" : "")}
              title={[
                clockTime(w.startSec, true) + " – " + clockTime(w.endSec, true),
                reason,
                selected.has(w.wordId) ? "点击保留" : "点击删除",
              ]
                .filter(Boolean)
                .join(" · ")}
              disabled={busy}
              onClick={() => toggle(w)}
            >
              {w.word}
            </button>
          );
        })}
      </div>
    </div>
  );
});

const empty: Keep[] = [];
export function Stage1TranscriptEditor({
  words: rawWords,
  transcription,
  onLock,
  onTranscribe,
  script = "",
  duration = 0,
  engine,
  defaultEngine = "tinyasr",
  videoSrc,
  waveformPath,
  lockedSegments = empty,
  draftKey,
  children,
}: {
  words: RawTranscriptItem[];
  transcription?: TranscriptionStatus;
  onLock: (k: Keep[]) => void;
  onTranscribe: (s: string, engine: Engine) => void;
  script?: string;
  duration?: number;
  engine?: Engine;
  defaultEngine?: Engine;
  videoSrc?: string;
  waveformPath?: string;
  lockedSegments?: Keep[];
  draftKey?: string;
  children?: React.ReactNode;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const bulk = useRef<HTMLInputElement>(null);
  const [time, move] = useState(0);
  const [engineChoice, choose] = useState<Engine>();
  const [confirming, requestConfirmation] = useState(false);
  const [edited, mark] = useState<Span[] | undefined>(() => readCuts(draftKey));
  // 空字符串可能是主动清空的草稿。只有未操作过的输入框才接受晚到的原稿。
  const [draft, set] = useState<string>();
  const text = draft ?? script;
  const busy = !!transcription && !transcription.error;
  useEffect(() => {
    // 另一个标签页开始任务后立即撤销本页的待确认操作，避免任务结束后又提交一次。
    if (busy) requestConfirmation(false);
  }, [busy]);
  const words = useMemo(() => playableWords(rawWords), [rawWords]);
  const total = duration || words.at(-1)?.endSec || 0;
  const cuts = useMemo(
    () => edited ?? gaps(total, lockedSegments),
    [edited, total, lockedSegments],
  );
  const selected = useMemo(
    () => new Set(words.filter((w) => contains(cuts, w)).map((w) => w.wordId)),
    [words, cuts],
  );
  const suggestions = useMemo(
    () => words.filter((w) => w.suggestedCut),
    [words],
  );
  const marked = suggestions.filter((w) => selected.has(w.wordId)).length;
  const removed = cuts.reduce((s, c) => s + c.endSec - c.startSec, 0);
  const pending = useMemo(
    () =>
      cuts.map((c) => ({
        ...c,
        title:
          words
            .filter((w) => contains([c], w))
            .map((w) => w.word)
            .join("") || "未转写区间",
      })),
    [words, cuts],
  );
  const rows = useMemo(() => {
    const grouped: RawTranscriptItem[][] = [];
    for (const w of words) {
      const row = grouped.at(-1);
      if (
        !row ||
        w.startSec - row[0].startSec >= 10 ||
        (w.startSec - row[0].startSec >= 5 &&
          /[。！？]$/.test(row.at(-1)!.word))
      )
        grouped.push([w]);
      else row.push(w);
    }
    return grouped;
  }, [words]);
  const active = words.find((w) => time >= w.startSec && time < w.endSec);
  useEffect(() => {
    if (bulk.current)
      bulk.current.indeterminate = marked > 0 && marked < suggestions.length;
  }, [marked, suggestions.length]);
  useEffect(() => {
    // 只移动逐字稿自身的滚动区，防止跟随播放时整页抖动，或把下方时间线滚出屏幕。
    const container = list.current;
    const current = container?.querySelector<HTMLElement>(
      '[aria-current="true"]',
    );
    if (!current || !container) return;
    const box = container.getBoundingClientRect(),
      at = current.getBoundingClientRect();
    if (at.top < box.top || at.bottom > box.bottom)
      container.scrollTop += at.top - box.top - box.height / 3;
  }, [active?.wordId]);

  // 只有显式的点词、点时间戳、拖动时间线才暂停并跳转。播放器上报时间只更新画面，不反向触发 seek。
  const seek = useCallback(
    (seconds: number) => {
      const target = Math.min(total, Math.max(0, seconds));
      const player = video.current;
      if (player) {
        if (!player.paused) player.pause();
        player.currentTime = target;
      }
      move(target);
    },
    [total],
  );
  const update = useCallback(
    (spans: Span[]) => {
      mark(spans);
      if (draftKey)
        try {
          sessionStorage.setItem("rough:" + draftKey, JSON.stringify(spans));
        } catch {
          /* 无存储权限时当前页仍可编辑。 */
        }
    },
    [draftKey],
  );
  const toggle = useCallback(
    (w: RawTranscriptItem) => {
      seek(w.startSec);
      update(
        contains(cuts, w) ? subtractSpans(cuts, [w]) : mergeSpans([...cuts, w]),
      );
    },
    [cuts, seek, update],
  );
  function lock() {
    const keep = keptSpans(total, cuts);
    if (keep.length) onLock(keep);
    else alert("至少保留一段");
  }
  function transcribe() {
    if (words.length && !confirming) {
      requestConfirmation(true);
      return;
    }
    requestConfirmation(false);
    onTranscribe(text, engineChoice ?? defaultEngine);
  }
  return (
    <>
      <section className="rough-script">
        <div className="rough-title">
          <h2>逐字稿粗剪</h2>
          {engine && <small>当前稿 · {engines[engine]}</small>}
        </div>
        <textarea
          rows={2}
          value={text}
          onChange={(e) => set(e.target.value)}
          placeholder="粘贴原稿，校正专有名词"
        />
        <div className="rough-source">
          <select
            aria-label="转写工具"
            disabled={busy}
            value={engineChoice ?? defaultEngine}
            onChange={(e) => choose(e.target.value as Engine)}
          >
            <option value="tinyasr">TinyASR · 简体中文</option>
            <option value="whisper">Whisper · 中文</option>
          </select>
          <button disabled={busy || confirming} onClick={transcribe}>
            {busy
              ? "转写中…"
              : transcription?.error
                ? "重试转写"
                : words.length
                  ? "重新转写"
                  : "开始转写"}
          </button>
        </div>
        {confirming && !busy && (
          <aside className="rough-confirm" aria-label="确认重新转写">
            <p>
              用 {engines[engineChoice ?? defaultEngine]}{" "}
              重新识别原片？旧稿会备份，删留时间保持不变。请重新核对切点。
            </p>
            <div>
              <button onClick={() => requestConfirmation(false)}>取消</button>
              <button className="active" onClick={transcribe}>
                确认重新转写
              </button>
            </div>
          </aside>
        )}
        {transcription && <TranscriptionProgress status={transcription} />}
        {!!words.length && (
          <div className="rough-bulk">
            <label>
              <input
                type="checkbox"
                ref={bulk}
                checked={!!marked && marked === suggestions.length}
                disabled={busy || !suggestions.length}
                onChange={(e) =>
                  update(
                    e.target.checked
                      ? mergeSpans([...cuts, ...suggestions])
                      : subtractSpans(cuts, suggestions),
                  )
                }
              />
              勾选全部建议删除项
            </label>
            <span>
              已选 {marked} / {suggestions.length}
            </span>
          </div>
        )}
        <p className="rough-help">
          {words.length
            ? "点词定位并切换删留 · 点时间只定位"
            : "转写后可逐词删留。直接锁定将保留整段原片。"}
        </p>
        <div ref={list} className="rough-words">
          {rows.map((row) => (
            <WordRow
              key={row[0].wordId}
              row={row}
              active={
                active && row.includes(active) ? active.wordId : undefined
              }
              selected={selected}
              busy={busy}
              seek={seek}
              toggle={toggle}
            />
          ))}
        </div>
      </section>
      <center className="rough-view">
        {videoSrc && (
          <video
            ref={video}
            src={videoSrc}
            controls
            preload="metadata"
            aria-label="口播原片"
            onLoadedMetadata={(e) => {
              if (time > 0) e.currentTarget.currentTime = time;
            }}
            onTimeUpdate={(e) => move(e.currentTarget.currentTime)}
            onSeeked={(e) => move(e.currentTarget.currentTime)}
          />
        )}
      </center>
      <section className="rough-inspector">
        <div className="rough-info">{children}</div>
        <div className="rough-title">
          <h2>待删片段</h2>
          <small>
            {cuts.length} 段 · {removed.toFixed(2)} 秒
          </small>
        </div>
        <div className="rough-pending">
          {pending.length === 0 && <p>标记后可在这里逐段回看。</p>}
          {pending.map((c, i) => (
            <div key={c.startSec} className="rough-item">
              <button
                aria-label={"定位待删片段 " + (i + 1)}
                onClick={() => seek(c.startSec)}
              >
                <span>{c.title}</span>
                <small>
                  {clockTime(c.startSec, true)} – {clockTime(c.endSec, true)}
                </small>
              </button>
              <button
                disabled={busy}
                aria-label={"恢复片段 " + (i + 1)}
                onClick={() =>
                  update(cuts.filter((s) => s.startSec !== c.startSec))
                }
              >
                恢复
              </button>
            </div>
          ))}
        </div>
        <div className="rough-submit">
          <div>
            <span>预计保留</span>
            <strong>{clockTime(Math.max(0, total - removed), true)}</strong>
          </div>
          <button
            className="active"
            disabled={busy || !total || removed >= total}
            onClick={lock}
          >
            锁定粗剪
          </button>
        </div>
      </section>
      <RoughTimeline
        path={waveformPath}
        time={time}
        duration={total}
        cuts={cuts}
        active={active}
        onSeek={seek}
      />
    </>
  );
}
