import React, { useState } from "react";
import {
  effective,
  type FilmLayer,
  type ReviewVersion,
  type Region,
} from "@workbench/schema";
import { api } from "../api/client";

const icons = {
  range: "M8 5H4v14h4m8-14h4v14h-4M8 12h8",
  select: "M4 4l16 7-7 2-2 7zM14 14l6 6",
  box: "M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M12 9v6M9 12h6",
  tune: "M4 7h4m4 0h8M4 17h8m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m4 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  compare: "M9 5H4v14h5M15 5h5v14h-5M12 3v18",
  prev: "M6 5v14M18 5L9 12l9 7Z",
  next: "M18 5v14M6 5l9 7-9 7Z",
  layers: "M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4",
  note: "M4 4h16v13h-9l-6 4V17H4ZM8 9h8m-8 4h5",
  wave: "M2 12h5l3-8 4 16 3-8h5",
};
export function ToolIcon({ icon }: { icon: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      className="jx-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[icon]} />
    </svg>
  );
}
export function Brand() {
  return (
    <span className="jx-brand">
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="10" fill="#5553d9" />
        <path
          d="M8 10v12m4-15v18"
          stroke="white"
          opacity=".62"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M16 9.5Q16 8 17.4 8.9L26 15q1.4 1 0 2l-8.6 6.1Q16 24 16 22.5Z"
          fill="white"
        />
      </svg>
      镜序
    </span>
  );
}

export const rect = (l?: FilmLayer): Region | undefined =>
  l && "x" in l ? { x: l.x, y: l.y, width: l.w, height: l.h } : undefined;

type Fields = {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string;
  color?: string;
  size?: number;
  src?: string;
  gain?: number;
  hidden?: boolean;
  head?: number;
  tail?: number;
};
export type Adjust = { id: string; values: Fields };
export function Movable({
  layer,
  update,
}: {
  layer: FilmLayer;
  update: (a: Fields) => void;
}) {
  if (!("x" in layer)) return null;
  return (
    <div
      className="jx-movable"
      style={{
        left: layer.x * 100 + "%",
        top: layer.y * 100 + "%",
        width: layer.w * 100 + "%",
        height: layer.h * 100 + "%",
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const bounds = e.currentTarget.parentElement!.getBoundingClientRect();
        const x = e.clientX,
          y = e.clientY;
        // 拖动的是位置示意框，不用另一套网页字体模拟送审画面。应用后播放的就是待审文件。
        e.currentTarget.onpointermove = (p) => {
          update({
            x: Math.max(
              0,
              Math.min(1 - layer.w, layer.x + (p.clientX - x) / bounds.width),
            ),
            y: Math.max(
              0,
              Math.min(1 - layer.h, layer.y + (p.clientY - y) / bounds.height),
            ),
          });
        };
        e.currentTarget.onlostpointercapture = () => {
          e.currentTarget.onpointermove = null;
        };
      }}
    />
  );
}

export function FineTune({
  v,
  project,
  adjust,
  set,
  save,
  cancel,
  busy,
  seek,
}: {
  v: ReviewVersion;
  project: string;
  adjust: Adjust;
  set: (a: Adjust) => void;
  save: (a: Adjust) => void;
  cancel: () => void;
  busy: boolean;
  seek: (t: number) => void;
}) {
  const film = v.film
    ? effective(v.film)
    : { head: 0, tail: 0, gain: 0, layers: [] };
  const list = film.layers.filter(
    (l) =>
      l.kind !== "region" &&
      l.start < film.head + v.check.durationSec &&
      l.end > film.head,
  );
  const layer = list.find((l) => l.id === adjust.id);
  const patch = adjust.values;
  const [file, choose] = useState<File>();
  const [progress, show] = useState("");
  function change(next: Fields) {
    set({ ...adjust, values: { ...patch, ...next } });
  }
  function slider(
    label: string,
    key: "size" | "x" | "y" | "w" | "h" | "gain",
    original: number,
    max: number,
    min = 0,
    step = 0.005,
  ) {
    const n = patch[key] ?? original;
    return (
      <label className="jx-slider">
        {label}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={n}
          onChange={(e) => change({ [key]: Number(e.target.value) })}
        />
        <output>
          {key === "gain" ? n + " dB" : Math.round(n * 1000) / 10 + "%"}
        </output>
      </label>
    );
  }
  async function apply() {
    let next = adjust;
    if (file) {
      show("正在添加素材…");
      try {
        const { assetPath } = await api(
          "/" +
            project +
            "/assets?" +
            new URLSearchParams({ name: file.name, role: "asset" }),
          file,
        );
        next = { ...adjust, values: { ...patch, src: assetPath } };
        set(next);
        choose(undefined);
        show("");
      } catch {
        show("素材添加失败，请检查文件。");
        return;
      }
    }
    save(next);
  }
  return (
    <fieldset
      className="jx-tune"
      disabled={busy || progress === "正在添加素材…"}
    >
      <div className="jr-line">
        <h2>微调</h2>
        <button onClick={cancel}>取消</button>
      </div>
      <select
        aria-label="微调对象"
        value={adjust.id}
        onChange={(e) => {
          const id = e.target.value;
          const l = list.find((l) => l.id === id);
          if (
            (file || Object.keys(patch).length) &&
            !confirm("切换对象将放弃未应用的微调，继续吗？")
          )
            return;
          set({ id, values: {} });
          choose(undefined);
          show("");
          if (l) seek(Math.max(0, l.start - film.head));
        }}
      >
        <option value="$film">整片 · 音量与首尾</option>
        {list.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
            {"hidden" in l && l.hidden ? " · 已隐藏" : ""}
          </option>
        ))}
      </select>
      {!layer && (
        <>
          {slider("音量", "gain", film.gain, 12, -30, 1)}
          {(["head", "tail"] as const).map((k) => (
            <label key={k}>
              {k === "head" ? "裁掉开头" : "裁掉结尾"}
              <input
                type="number"
                min={0}
                step={0.1}
                value={patch[k] ?? film[k]}
                onChange={(e) => change({ [k]: Number(e.target.value) })}
              />{" "}
              秒
            </label>
          ))}
          {!list.length && (
            <p>这一版没有独立图层。字幕、配乐等可写批注交给 Agent。</p>
          )}
        </>
      )}
      {layer?.kind === "text" && (
        <>
          <textarea
            aria-label="文字内容"
            maxLength={320}
            value={patch.text ?? layer.text}
            onChange={(e) => change({ text: e.target.value })}
          />
          <label>
            文字颜色
            <input
              type="color"
              value={patch.color ?? layer.color}
              onChange={(e) => change({ color: e.target.value })}
            />
          </label>
          {slider("字号", "size", layer.size, 0.4, 0.005, 0.001)}
        </>
      )}
      {layer && "x" in layer && (
        <>
          <small>在画面上拖动定位框，应用后查看实际效果。</small>
          {slider("水平", "x", layer.x, 1 - (patch.w ?? layer.w))}
          {slider("垂直", "y", layer.y, 1 - (patch.h ?? layer.h))}
          {slider("宽度", "w", layer.w, 1 - (patch.x ?? layer.x), 0.01)}
          {slider("高度", "h", layer.h, 1 - (patch.y ?? layer.y), 0.01)}
        </>
      )}
      {layer &&
        "gain" in layer &&
        slider("音量", "gain", layer.gain, 12, -60, 1)}
      {layer && "src" in layer && (
        <label className="jx-file">
          {file?.name ?? "替换素材…"}
          <input
            key={layer.id}
            hidden
            type="file"
            accept={
              layer.kind === "video"
                ? ".mp4"
                : layer.kind === "image"
                  ? ".png,.jpg,.jpeg,.webp"
                  : ".wav,.m4a,.mp3"
            }
            onChange={(e) => choose(e.currentTarget.files?.[0])}
          />
        </label>
      )}
      {layer && "hidden" in layer && (
        <label>
          <input
            type="checkbox"
            checked={patch.hidden ?? layer.hidden}
            onChange={(e) => change({ hidden: e.target.checked })}
          />
          {"gain" in layer ? "静音" : "隐藏"}
        </label>
      )}
      <p>{progress || "生成新版本，保留本版。确认效果后即可终审、导出。"}</p>
      <button
        className="jr-primary"
        disabled={!file && !Object.keys(patch).length}
        onClick={apply}
      >
        {busy ? "正在合成并体检…" : "应用并预览"}
      </button>
    </fieldset>
  );
}
