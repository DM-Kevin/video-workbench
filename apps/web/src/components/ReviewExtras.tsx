import React, { useRef, useState } from "react";
import {
  reviewChanges,
  stageNames,
  type ReviewState,
  type ReviewPreview,
} from "@workbench/schema";
import { base } from "../api/client";
import { clockTime } from "./rough-cut";

type PreviewProps = {
  project: string;
  pause: () => void;
  items?: ReviewPreview[];
};
const names = { frame: "关键帧", cover: "封面", opening: "片头" };

// 用原生对话框放大附件，关闭即卸载播放器。主播放器的时间、区域和未提交的批注都留在原处。
export function ReviewExtras({ project, pause, items }: PreviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [active, show] = useState<{ item: ReviewPreview; label: string }>();
  if (!items?.length) return null;
  const url = (item: ReviewPreview) =>
    base + "/" + encodeURIComponent(project) + "/media/" + item.path;
  let number = 0;
  return (
    <div className="jr-extras">
      <div className="jr-stills">
        {items.map((item) => {
          const label =
            names[item.kind] + (item.kind === "frame" ? " " + ++number : "");
          return (
            <button
              type="button"
              key={item.path}
              aria-label={"查看" + label}
              onClick={() => {
                pause();
                show({ item, label });
                dialog.current?.showModal();
              }}
            >
              {item.kind === "opening" ? (
                <video src={url(item)} preload="metadata" muted playsInline />
              ) : (
                <img src={url(item)} alt="" loading="lazy" />
              )}
              <span>
                {item.kind === "opening" ? "▶ " : ""}
                {label}
              </span>
            </button>
          );
        })}
      </div>
      <dialog
        ref={dialog}
        aria-label="预览附件"
        onClose={() => show(undefined)}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        {active && (
          <>
            <div className="jr-line">
              <h3>{active.label}</h3>
              <button type="button" onClick={() => dialog.current?.close()}>
                关闭
              </button>
            </div>
            {active.item.kind === "opening" ? (
              <video
                src={url(active.item)}
                controls
                playsInline
                autoPlay
                aria-label="片头预演"
              />
            ) : (
              <img alt={active.label} src={url(active.item)} />
            )}
          </>
        )}
      </dialog>
    </div>
  );
}

// 复盘只在终审后按需展开。保留反馈原话和下一版说明的区别，避免自动给 Agent 的修改打分。
export function ReviewRecap({
  data,
  select,
}: {
  data: ReviewState;
  select: (id: string, at?: number) => void;
}) {
  const rows = reviewChanges(data);
  if (!rows.length) return null;
  return (
    <details className="jr-recap">
      <summary>本期返修回顾 · {rows.length} 条</summary>
      {rows.map((row, i) => {
        const v = data.versions.find((v) => v.id === row.from)!;
        return (
          <article key={i}>
            <small>{row.topics.join(" · ")}</small>
            <p>{row.text}</p>
            <button onClick={() => select(row.from, row.timeSec ?? 0)}>
              {stageNames[v.stage]} V{v.number}　
              {row.timeSec === undefined
                ? row.scope
                : clockTime(row.timeSec, true)}{" "}
              ↗
            </button>
            {row.response && (
              <details>
                <summary>
                  {row.from === row.to ? "调整后的方案" : "下一版说明"}
                </summary>
                <p>{row.response}</p>
              </details>
            )}
          </article>
        );
      })}
    </details>
  );
}
