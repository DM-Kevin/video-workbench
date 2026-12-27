import React from "react";
import {
  AbsoluteFill,
  Audio,
  Sequence,
  Track,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  calcSfxPlacement,
  lessonPlan,
  SFX_HIT_OFFSET_MS,
  type Lesson,
  type Side,
  type Shot,
} from "@workbench/schema";
import { box, center, ease, ink, muted, row, rust, teal } from "./ui";
import { LessonScene } from "./Scene";

export type LessonProps = {
  data: Lesson;
  side: Side;
  sounds?: Record<string, string>;
};
function Board({
  data,
  side,
  shot,
  number,
  count,
}: {
  data: Lesson;
  side: Side;
  shot: Shot;
  number: number;
  count: number;
}) {
  const f = useCurrentFrame(),
    isB = side === "B",
    color = isB ? teal : rust;
  const done = shot.id === "rename" && f >= shot.events[2].frame;
  return (
    <AbsoluteFill
      style={{
        height: 1080,
        width: 1920,
        overflow: "hidden",
        whiteSpace: "nowrap",
        fontFamily:
          '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif',
        fontSize: 36,
        fontWeight: 500,
        lineHeight: 1.34,
        color: ink,
        fontVariantNumeric: "tabular-nums",
        background: isB
          ? "linear-gradient(132deg,#f5fcf9,#c6ebe3 68%,#9adcce)"
          : "linear-gradient(132deg,#f7faff,#dbe8fa 68%,#becff1)",
      }}
    >
      <svg width={1920} height={1080} style={box(0, 0)} aria-hidden>
        {[0, 1, 2].map((i) => (
          <path
            key={i}
            d={
              "M-10 " +
              (520 + 150 * i) +
              " Q 820 " +
              (1360 + Math.sin((f + shot.from) / 100) * 65 + i * 86) +
              " 1930 " +
              (-340 + 280 * i) +
              " V1090H-10Z"
            }
            fill={isB ? "#2b9c9710" : "#306bbc0e"}
            stroke="#ffffff80"
            strokeWidth={2}
          />
        ))}
      </svg>
      <div
        style={{ ...row, ...box(96, 48, 1728), fontSize: 32, fontWeight: 680 }}
      >
        <span
          style={{
            ...center,
            width: 56,
            height: 50,
            borderRadius: 12,
            fontWeight: 800,
            fontFamily: "Arial",
            background: color,
            color: "white",
          }}
        >
          {side}
        </span>
        {isB ? data.right : data.left}
        <span style={{ fontWeight: 500, color: muted }}>／　{data.topic}</span>
        <span
          style={{
            marginLeft: "auto",
            fontWeight: 500,
            fontSize: 28,
            color: "#38546b",
          }}
        >
          教学模拟　·　非实测用时
        </span>
      </div>
      <div
        style={{
          ...box(93, 112),
          fontSize: 70,
          fontWeight: 750,
          letterSpacing: -1.4,
        }}
      >
        {done ? "改完第一份，" : shot.title}
        <span style={{ color }}>
          {done ? "还剩 " + (data.rows.length - 1) + " 份" : shot.focus}
        </span>
      </div>
      <div
        style={{
          ...box(96, 236, 1728, 740),
          translate:
            "0 " + (number === 1 ? 0 : 14 * (1 - ease(f, 0, 11))) + "px",
        }}
      >
        <LessonScene data={data} shot={shot} frame={f} />
      </div>
      <div style={{ ...box(97, 1008, 1726), ...row }}>
        {Array.from({ length: count }, (_, i) => (
          <div
            key={i}
            style={{
              flex: 1,
              height: 8,
              background: "#1731491a",
              borderRadius: 5,
            }}
          >
            <div
              style={{
                height: "100%",
                width:
                  100 *
                    (i < number - 1
                      ? 1
                      : i === number - 1
                        ? (f + 1) / shot.frames
                        : 0) +
                  "%",
                borderRadius: 5,
                background: color,
              }}
            />
          </div>
        ))}
        <span style={{ fontSize: 26, fontWeight: 650, color: muted }}>
          {String(number).padStart(2, "0")} / {String(count).padStart(2, "0")}
        </span>
      </div>
    </AbsoluteFill>
  );
}

export function ComparisonLesson({ data, side, sounds }: LessonProps) {
  const plan = lessonPlan(data, side),
    { fps } = useVideoConfig();
  // 组件内只读取当前分镜的局部帧。预览、导出和跳到第 N 帧时，状态都由同一份数据决定。
  return (
    <AbsoluteFill className="vw-lesson">
      <style>{".vw-lesson * { box-sizing:border-box }"}</style>
      <Track name="操作演示">
        {plan.shots.map((s, i) => (
          <Sequence
            key={s.id}
            name={s.title + s.focus}
            from={s.from}
            durationInFrames={s.frames}
          >
            <Board
              data={data}
              side={side}
              shot={s}
              number={i + 1}
              count={plan.shots.length}
            />
          </Sequence>
        ))}
      </Track>
      {sounds &&
        plan.shots.flatMap((s) =>
          s.events.map(({ frame, sfx }) => {
            const { fromFrame, trimStartFrames } = calcSfxPlacement(
              s.from + frame,
              SFX_HIT_OFFSET_MS[sfx],
              fps,
            );
            return (
              <Sequence
                key={s.id + "-" + frame}
                from={fromFrame}
                durationInFrames={Math.ceil(fps * 0.85)}
                layout="none"
              >
                <Audio
                  src={sounds[sfx]}
                  startFrom={trimStartFrames}
                  volume={sfx === "tick" ? 0.45 : 0.65}
                />
              </Sequence>
            );
          }),
        )}
    </AbsoluteFill>
  );
}
