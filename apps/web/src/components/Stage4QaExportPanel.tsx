import React, { useState, useEffect, useRef } from "react";
import type { TimelineProject, QaReport } from "@workbench/schema";
import { api, base } from "../api/client";

type PacePassage = {
  startSec: number;
  endSec: number;
  meanArea: number;
  peakArea: number;
};

type PaceReport = {
  file: string;
  scope: "rough_cut" | "sample" | "full";
  stillRatio: number;
  quietRuns: PacePassage[];
  weakestPassages: PacePassage[];
};

export function Stage4QaExportPanel({
  timeline,
  path,
  task,
  flush,
  qaReport,
  id,
  progress,
}: {
  timeline: TimelineProject;
  path: string;
  task: (s: string) => void;
  flush: () => Promise<void>;
  qaReport?: QaReport;
  id?: string;
  progress?: number;
}) {
  const [qa, set] = useState(qaReport),
    [sheet, image] = useState(""),
    [joins, setJoins] = useState(""),
    [pace, setPace] = useState<PaceReport | null>(null),
    [result, link] = useState(""),
    [action, start] = useState(""),
    version = useRef(0);
  const busy = !!action;
  useEffect(() => {
    version.current++;
    set(qaReport);
    image("");
    setJoins("");
    setPace(null);
    link("");
  }, [timeline]);
  async function act(kind: string, mode?: string) {
    const ticket = version.current;
    start(kind);
    try {
      await flush();
      const r = await api(path + kind, mode ? { mode, sceneId: id } : {});
      // 质检与导出可能跨越多次 SSE 更新，旧结果不能让新时间线获得导出资格。
      if (ticket !== version.current) return;
      if (kind === "qa") set(r);
      else if (kind === "contact-sheet")
        image(base + path + "media/qa/contact_sheet.png?" + Date.now());
      else if (kind === "joins")
        setJoins(
          r.joinsPath
            ? base + path + "media/qa/joins_strip.png?" + Date.now()
            : "",
        );
      else if (kind === "pace") setPace(r);
      else {
        // 样片或成片重新渲染后，已有的像素报告可能对应另一个文件。
        if (mode !== "scene_alpha") setPace(null);
        link(
          base +
            path +
            "media/exports/" +
            (r.mp4Path ?? r.movPath).split("/").pop(),
        );
      }
    } finally {
      start("");
    }
  }
  return (
    <>
      <button disabled={busy} onClick={() => act("qa")}>
        执行质检
      </button>
      {qa?.passed && <p style={{ color: "#54e8b8" }}>质检通过</p>}
      {[qa?.errors, qa?.warnings].map((items, i) =>
        items?.map((x, j) => (
          <p key={j} style={{ color: i ? "orange" : "#ff7385" }}>
            {x.code} · {x.message} {x.sceneId ?? x.captionId}{" "}
            {x.startFrame != null && x.startFrame + "–" + x.endFrame}
          </p>
        )),
      )}
      <div>
        <button disabled={busy} onClick={() => act("contact-sheet")}>
          生成九宫格
        </button>
        <button disabled={busy} onClick={() => act("joins")}>
          生成转场接缝图
        </button>
        <button disabled={busy} onClick={() => act("pace")}>
          像素节奏检测
        </button>
      </div>
      {sheet && (
        <>
          <a target="_blank" href={sheet}>
            <img src={sheet} />
          </a>
          <button onClick={() => task("visual_qa")}>
            复制给 Agent 视觉复核
          </button>
        </>
      )}
      {joins && (
        <a target="_blank" href={joins}>
          <img src={joins} />
        </a>
      )}
      {pace && (
        <div style={{ fontSize: 12, opacity: 0.9 }}>
          <p>
            {pace.scope === "rough_cut"
              ? "粗剪（不含合成字幕和动效）"
              : pace.scope === "sample"
                ? "样片（仅覆盖样片时长）"
                : pace.scope === "full"
                  ? "完整成片"
                  : "检测文件"}
            　{pace.file}
          </p>
          <p>
            低变化采样占比 {(pace.stillRatio * 100).toFixed(1)}%，
            持续低变化片段 {pace.quietRuns.length} 处
          </p>
          <p>
            低变化不代表质检不合格。请回看下列片段，确认打字、指针或局部高亮等动作是否清楚。
          </p>
          {pace.weakestPassages.map((p, i) => (
            <p key={i} style={{ color: "orange" }}>
              建议回看 #{i + 1}　{p.startSec}s–{p.endSec}s（变化率{" "}
              {(p.meanArea * 100).toFixed(1)}%）
            </p>
          ))}
        </div>
      )}
      <div>
        <button disabled={busy} onClick={() => act("render", "preview_half")}>
          快速 540p 样片
        </button>
        <button disabled={busy} onClick={() => act("render", "sample15s")}>
          15s 样片 MP4
        </button>
        <button
          className="active"
          disabled={busy || !qa?.passed}
          onClick={() => act("render", "full")}
        >
          导出完整成片 MP4
        </button>
        <button
          disabled={
            busy ||
            !timeline.scenes.some((s) => s.id === id && "templateId" in s)
          }
          onClick={() => act("render", "scene_alpha")}
        >
          当前镜头透明 ProRes 4444
        </button>
      </div>
      {busy && (
        <progress
          value={action === "render" && progress !== 1 ? progress : undefined}
          max={1}
        />
      )}
      {result && (
        <a style={{ color: "cyan" }} download href={result}>
          下载导出文件
        </a>
      )}
    </>
  );
}
