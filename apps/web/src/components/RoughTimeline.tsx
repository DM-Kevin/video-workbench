import React, { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { clockTime, type Span } from "./rough-cut";

// 音频始终按原片时间绘制。波形下载和解码不占用视频播放器，加载失败仍能拖动时间线。
function useWaveform(path?: string) {
  const [peaks, set] = useState<number[]>([]);
  useEffect(() => {
    if (!path) return;
    let live = true;
    api(path)
      .then((data) => {
        if (live && Array.isArray(data.peaks)) set(data.peaks);
      })
      .catch(() => {
        if (live) set([]);
      });
    return () => {
      live = false;
    };
  }, [path]);
  return useMemo(() => {
    if (!peaks.length) return "";
    return peaks
      .map((v, i) => {
        const height = Math.max(0.7, v * 22);
        return (
          "M" +
          ((i * 4800) / peaks.length).toFixed(1) +
          " " +
          (24 - height).toFixed(1) +
          "v" +
          (2 * height).toFixed(1)
        );
      })
      .join("");
  }, [peaks]);
}

export function RoughTimeline({
  path,
  duration,
  time,
  cuts,
  active,
  onSeek,
}: {
  path?: string;
  duration: number;
  time: number;
  cuts: Span[];
  active?: Span;
  onSeek: (t: number) => void;
}) {
  const waveform = useWaveform(path);
  const [zoom, changeZoom] = useState(1);
  const [anchor, setAnchor] = useState(0);
  const width = duration / zoom;
  // 放大时围绕当前播放头显示，播放或点词离开可见区域后再翻页，避免拖动时标尺跟着指针移动。
  const left = Math.max(0, Math.min(duration - width, anchor - width / 2));
  useEffect(() => {
    if (time < left - 0.001 || time > left + width + 0.001) setAnchor(time);
  }, [time, left, width]);
  const x = (s: number) => ((s - left) / width) * 100 + "%";
  const rect = (s: Span) => ({
    left: x(s.startSec),
    width: ((s.endSec - s.startSec) / width) * 100 + "%",
  });
  if (!duration) return null;
  return (
    <div className="rough-track">
      <div className="rough-track-tools">
        <strong>原片时间线</strong>
        <span className="rough-time">
          <b>{clockTime(time, true)}</b> / {clockTime(duration, true)}
        </span>
        <span className="rough-legend">待删除</span>
        <div className="rough-zoom" role="group" aria-label="时间线缩放">
          {[1, 4, 10].map((n) => (
            <button
              key={n}
              aria-pressed={zoom === n}
              onClick={() => {
                setAnchor(time);
                changeZoom(n);
              }}
            >
              {n === 1 ? "全片" : n + "×"}
            </button>
          ))}
        </div>
      </div>
      <div className="rough-ruler" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} style={{ left: i * 12.5 + "%" }}>
            {clockTime(left + (i * width) / 8, width < 12)}
          </span>
        ))}
      </div>
      <div className="rough-wave">
        {waveform && (
          <svg
            viewBox={[(left / duration) * 4800, 0, 4800 / zoom, 48].join(" ")}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d={waveform} />
          </svg>
        )}
        {cuts.map((s) => (
          <i key={s.startSec} style={rect(s)} className="rough-removed" />
        ))}
        {active && <i className="rough-current" style={rect(active)} />}
        <i
          className="rough-head"
          style={{ left: x(Math.max(left, Math.min(time, left + width))) }}
        />
        <input
          type="range"
          aria-label="原片时间线"
          min={left}
          max={left + width}
          step="0.01"
          value={time}
          aria-valuetext={clockTime(time, true)}
          onChange={(e) => onSeek(e.currentTarget.valueAsNumber)}
        />
      </div>
    </div>
  );
}
