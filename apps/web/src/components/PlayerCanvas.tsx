import React, { useRef, useState, useEffect } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { duration, type TimelineProject } from "@workbench/schema";
import { MainVideo } from "@workbench/remotion";
import { MiniTrackBar } from "./MiniTrackBar";

export function PlayerCanvas({
  timeline: t,
  frame,
  selected,
  onFrame,
  task,
}: {
  timeline: TimelineProject;
  frame: number;
  selected: string;
  onFrame: (n: number) => void;
  task: (kind: string, o: object) => void;
}) {
  const ref = useRef<PlayerRef>(null),
    [sample, set] = useState(true),
    [drawing, toggle] = useState(false),
    // 抖音 9:16 竖屏安全区参考线开关（仅预览叠加，不影响实际渲染）
    [safeZone, setSafeZone] = useState(false),
    [instruction, text] = useState(""),
    [box, update] = useState<{ x: number; y: number; w: number; h: number }>(),
    start = useRef<number[]>([]);
  const { width, height, fps } = t.meta.canvas,
    n = sample
      ? Math.min(duration(t), fps * t.meta.previewSampleSeconds)
      : duration(t);
  useEffect(() => {
    const p = ref.current;
    const report = (e: { detail: { frame: number } }) =>
      onFrame(e.detail.frame);
    p?.addEventListener("frameupdate", report);
    return () => p?.removeEventListener("frameupdate", report);
  }, [onFrame]);
  useEffect(() => {
    const s = t.scenes.find((s) => s.id === selected);
    if (s) {
      if (s.startFrame >= n) set(false);
      requestAnimationFrame(() => ref.current?.seekTo(s.startFrame));
    }
  }, [selected]);
  function point(e: React.MouseEvent) {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map(
      (v) => Math.min(1, Math.max(0, v)),
    );
  }
  function drag(e: React.MouseEvent) {
    if (!start.current.length) return;
    const [x, y] = point(e),
      [a, b] = start.current;
    update({
      x: Math.min(a, x),
      y: Math.min(b, y),
      w: Math.abs(x - a),
      h: Math.abs(y - b),
    });
  }
  return (
    <>
      <nav>
        <button
          className={sample ? "active" : ""}
          onClick={() => {
            set(true);
            ref.current?.seekTo(0);
          }}
        >
          15s 样片
        </button>
        <button className={!sample ? "active" : ""} onClick={() => set(false)}>
          全片
        </button>
        <button
          className={safeZone ? "active" : ""}
          onClick={() => setSafeZone(!safeZone)}
        >
          抖音安全区
        </button>
        <button
          onClick={() => {
            ref.current?.pause();
            toggle(!drawing);
            update(undefined);
          }}
        >
          {drawing ? "取消" : "框选批注"}
        </button>
      </nav>
      <div
        style={{
          position: "relative",
          width: "min(95%, " + (height > width ? 33 : 92) + "vh)",
          aspectRatio: width + "/" + height,
        }}
      >
        <Player
          ref={ref}
          component={MainVideo}
          inputProps={{
            timeline: t,
            assetBaseUrl: "/api/projects/" + t.projectId + "/media",
            previewMode: sample ? "sample15s" : "full",
          }}
          compositionWidth={width}
          compositionHeight={height}
          fps={fps}
          durationInFrames={n}
          controls={!drawing}
          style={{ width: "100%" }}
        />
        {safeZone && (
          <div
            data-testid="safe-zone"
            style={{
              position: "absolute",
              left: "6%",
              top: "10%",
              width: "80%",
              height: "70%",
              border: "2px dashed rgba(248, 113, 113, 0.85)",
              boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.16)",
              pointerEvents: "none",
            }}
          />
        )}
        {drawing && (
          <div
            data-testid="box"
            style={{ position: "absolute", inset: 0, cursor: "crosshair" }}
            onPointerDown={(e) =>
              e.currentTarget.setPointerCapture?.(e.pointerId)
            }
            onMouseDown={(e) => (start.current = point(e))}
            onMouseMove={drag}
            onMouseUp={(e) => {
              drag(e);
              start.current = [];
            }}
          >
            {box && (
              <div
                style={{
                  position: "absolute",
                  pointerEvents: "none",
                  border: "2px solid red",
                  left: box.x * 100 + "%",
                  top: box.y * 100 + "%",
                  width: box.w * 100 + "%",
                  height: box.h * 100 + "%",
                }}
              />
            )}
          </div>
        )}
      </div>
      {drawing && box && (
        <div>
          <input
            placeholder="修改意见"
            value={instruction}
            onChange={(e) => text(e.target.value)}
          />
          <button
            disabled={!instruction}
            onClick={() => {
              const active = t.scenes.filter(
                  (s) => s.startFrame <= frame && s.endFrame > frame,
                ),
                sceneId = (
                  active.find((s) => s.id === selected) ?? active.at(-1)
                )?.id;
              if (!sceneId) return alert("当前帧没有镜头");
              task("apply_annotation", { sceneId, frame, instruction, box });
              toggle(false);
              text("");
            }}
          >
            提交批注
          </button>
        </div>
      )}
      <small>
        第 {frame} 帧　/　{n} 帧
      </small>
      <MiniTrackBar
        timeline={t}
        frame={frame}
        totalFrames={n}
        onSeek={(f) => ref.current?.seekTo(f)}
      />
    </>
  );
}
