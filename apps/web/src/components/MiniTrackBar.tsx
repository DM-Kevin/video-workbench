import React from "react";
import type { TimelineProject } from "@workbench/schema";
export function MiniTrackBar({
  timeline: t,
  totalFrames: n,
  onSeek,
  frame,
}: {
  timeline: TimelineProject;
  totalFrames: number;
  onSeek: (f: number) => void;
  frame: number;
}) {
  const rows = [
    [{ startFrame: 0, endFrame: n }],
    t.scenes.filter((s) => s.kind !== "aroll_camera"),
    t.captions,
    [
      ...(t.audio.bgm ? [{ startFrame: 0, endFrame: n }] : []),
      ...t.audio.sfxCues.map((x) => ({
        startFrame: x.frame,
        endFrame: x.frame + 3,
      })),
    ],
  ];
  return (
    <div className="tracks">
      <div>
        {["A-Roll", "B-Roll & 动效", "字幕", "BGM & SFX"].map((x) => (
          <div key={x}>{x}</div>
        ))}
      </div>
      <div
        style={{ position: "relative", flex: 1, overflow: "hidden" }}
        data-testid="tracks"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onSeek(
            Math.min(n - 1, Math.round((n * (e.clientX - r.left)) / r.width)),
          );
        }}
      >
        {rows.map((items, i) => (
          <div key={i} style={{ position: "relative" }}>
            {items.map((x, j) => (
              <i
                key={j}
                style={{
                  position: "absolute",
                  top: 2,
                  height: 15,
                  left: (x.startFrame * 100) / n + "%",
                  width: ((x.endFrame - x.startFrame) * 100) / n + "%",
                  background: [
                    "#43628e",
                    "#238bab",
                    "#8674c2",
                    j ? "#ffe487" : "#278376",
                  ][i],
                  borderRight: "1px solid black",
                }}
              />
            ))}
          </div>
        ))}
        <i
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: (frame * 100) / n + "%",
            borderLeft: "2px solid white",
          }}
        />
      </div>
    </div>
  );
}
