import React from "react";
import { Img, useCurrentFrame, useVideoConfig } from "remotion";
import {
  measureDisplayChars,
  type TemplatePropSchemas,
} from "@workbench/schema";
import { approach } from "../motion";
import { asset, type CardProps } from "../tokens";

type Flow = ReturnType<typeof TemplatePropSchemas.step_flow.parse>;

import { stepFlowHits } from "@workbench/schema";
export { stepFlowHits };

// 保持标题全文，竖屏横排的长标题最多断成两行。先按字宽估计字号，
// 对 W、M 等超宽字符留额外余量，避免间距被英文缩写吃掉。
function units(text: string) {
  return measureDisplayChars(text) + (text.match(/[MW@%]/g)?.length ?? 0) * 0.4;
}
function fit(text: string, size: number, space: number) {
  return Math.min(size, space / Math.max(1, units(text) * 1.08));
}
function labelLines(text: string, size: number, space: number) {
  if (units(text) * size * 1.08 <= space) return [text];
  const letters = [...text];
  let i = 1;
  while (
    i < letters.length - 1 &&
    units(letters.slice(0, i).join("")) < units(text) / 2
  )
    i++;
  return [letters.slice(0, i).join(""), letters.slice(i).join("")];
}

export function StepFlowDiagram({
  layout: l,
  props,
  tokens,
  transition,
  durationInFrames,
  image,
  assetBaseUrl = "",
}: CardProps) {
  const { steps, direction, activeIndex } = props as Flow;
  const f = useCurrentFrame(),
    { width, height } = useVideoConfig();
  const n = steps.length,
    row = direction === "row",
    portrait = height > width;
  const hits =
    (props as Flow).stepOffsets ?? stepFlowHits(durationInFrames, activeIndex);
  // 极短镜头可能多步同帧到达。只绘制最后一个已抵达节点，避免重复音效指示或除零。
  const current = Math.max(0, hits.filter((hit) => hit <= f).length - 1);
  const start = hits[current],
    next = hits[current + 1] ?? durationInFrames;
  const period = Math.max(1, next - start),
    elapsed = Math.max(0, f - start);
  const phase = Math.min(1, (elapsed + 1) / period);
  const enterFrames = { snappy: 10, normal: 17, smooth: 24 }[l.entranceSpeed];
  const enter = approach(f, 0, Math.min(enterFrames, durationInFrames));
  const focus = approach(
    elapsed,
    0,
    Math.min(enterFrames, Math.ceil(period * 0.45)),
  );
  // 前半拍先读当前说明，后半拍才沿真实路径送出信号。最后一步不再向后传递，
  // 防止未讲到的步骤看起来像已经执行。命中前一帧保留信号，命中当帧切换状态。
  const u = Math.max(0, Math.min(1, (elapsed / period - 0.5) * 2));
  const progress = u * u * (3 - 2 * u);
  const c = l.accentColor,
    font = l.fontSizeScale;
  const w = portrait ? 840 : row ? 1512 : 1340;
  const spacing = portrait ? 182 : 126;
  const h = row ? 428 : spacing * n + 48;
  const radius = row && portrait && n >= 4 ? 35 : row ? 46 : portrait ? 47 : 37;
  const point = (i: number) =>
    row
      ? { x: (w * (i + 0.5)) / n, y: 104 }
      : { x: portrait ? 102 : 95, y: 24 + spacing * (i + 0.5) };
  const at = point(current);
  const anchor = { top: 0, "upper-mid": 0.3, center: 0.5, "lower-third": 1 }[
    l.safeArea
  ];
  // 竖版与字幕共用 46% 中线，横向限制在 7%–85%，末端留到 71% 给字幕让位。
  // 使用父容器百分比与 SVG 等比缩放，在半屏 B-roll 中也能保住完整连接线。
  // 再应用用户的显式偏移和比例，保证画布批注的像素量与面板一致。
  const safeHeight = portrait ? 60 : 65;
  const hasImage = Boolean(image),
    totalHeight = h + (hasImage ? (portrait ? 270 : 170) : 0);
  const scale = 1 - (1 - enter) * (transition === "zoom_in" ? 0.12 : 0.035);
  return (
    <div
      data-direction={direction}
      style={{
        position: "absolute",
        left: portrait ? "46%" : "50%",
        top: (portrait ? 11 : 8) + safeHeight * anchor + "%",
        width: portrait ? "78%" : "80%",
        height: "min(" + totalHeight + "px," + safeHeight + "%)",
        transformOrigin: "50% " + anchor * 100 + "%",
        transform:
          "translate(-50%,-" +
          anchor * 100 +
          "%) translate(" +
          l.offsetX +
          "px," +
          l.offsetY +
          "px) scale(" +
          l.scale +
          ")",
        fontFamily: tokens.font,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          transform:
            "translateY(" +
            (transition === "slide_up" ? 58 * (1 - enter) : 0) +
            "px) scale(" +
            scale +
            ")",
          clipPath:
            transition === "wipe"
              ? "inset(0 " + 15 * (1 - enter) + "% 0 0)"
              : undefined,
        }}
      >
        {image && (
          <Img
            src={asset(assetBaseUrl, image)}
            style={{
              width: "88%",
              height: (100 * (totalHeight - h)) / totalHeight + "%",
              objectFit: "contain",
            }}
          />
        )}
        <svg
          width="100%"
          height={(100 * h) / totalHeight + "%"}
          viewBox={"0 0 " + w + " " + h}
          role="img"
          aria-label={steps[current].title + "，" + steps[current].description}
        >
          <rect
            x={2}
            y={2}
            width={w - 4}
            height={h - 4}
            rx={34 + (transition === "morph" ? 65 * (1 - enter) : 0)}
            fill="#081527"
            fillOpacity={l.bgOpacity}
            stroke={c}
            strokeOpacity={0.27}
            strokeWidth={2}
          />
          {!row && (
            <rect
              x={22}
              y={at.y - spacing / 2 + 7}
              width={w - 44}
              height={spacing - 14}
              rx={23}
              fill={c}
              fillOpacity={0.09 + 0.07 * (1 - focus)}
            />
          )}
          {/* 轨道与节点使用同一个坐标系。已通过的路段保留实线，未来路段以虚线显示。
            白芯是实际移动的信号包，与填充边缘严格同行，不用播放器外的计时器。 */}
          {steps.slice(1).map((_, i) => {
            const a = point(i),
              b = point(i + 1),
              p =
                i < current
                  ? 1
                  : i === current && current < activeIndex
                    ? progress
                    : 0;
            const inset = radius + 7;
            const x = a.x + (row ? inset : 0),
              y = a.y + (row ? 0 : inset);
            const endX = b.x - (row ? inset : 0),
              endY = b.y - (row ? 0 : inset);
            const px = x + (endX - x) * p,
              py = y + (endY - y) * p;
            return (
              <g key={i} strokeLinecap="round">
                <line
                  x1={x}
                  y1={y}
                  x2={endX}
                  y2={endY}
                  stroke="#7893b0"
                  opacity={0.55}
                  strokeWidth={4}
                  strokeDasharray="3 11"
                />
                {p > 0 && (
                  <line
                    x1={x}
                    y1={y}
                    x2={px}
                    y2={py}
                    stroke={c}
                    strokeWidth={6}
                    opacity={p === 1 ? 0.73 : 1}
                  />
                )}
                {p > 0 && p < 1 && (
                  <g
                    data-signal={p}
                    transform={"translate(" + px + " " + py + ")"}
                  >
                    <circle r={20} fill={c} opacity={0.24} />
                    <circle r={11} fill="white" stroke={c} strokeWidth={5} />
                  </g>
                )}
              </g>
            );
          })}
          {steps.map(({ title, description }, i) => {
            const { x, y } = point(i),
              now = i === current,
              done = i < current,
              reached = now || done;
            const labelColor = now ? "#fff" : done ? "#cde2f7" : "#9db2ca";
            const titleSize =
              (portrait ? (row ? 36 : 49) : row ? 42 : 44) * font;
            const available = row ? w / n - 27 : portrait ? w - 218 : 475;
            const lines = row
              ? labelLines(title, titleSize, available)
              : [title];
            const size = Math.min(
              ...lines.map((line) => fit(line, titleSize, available)),
            );
            const centerY = row ? 205 : y - (portrait && reached ? 27 : 0);
            return (
              <g
                key={i}
                data-step-state={now ? "current" : done ? "done" : "pending"}
              >
                <g transform={"translate(" + x + " " + y + ")"}>
                  {now && (
                    <>
                      <circle
                        r={radius + 9}
                        fill="none"
                        stroke={c}
                        strokeOpacity={0.23}
                        strokeWidth={5}
                      />
                      <circle
                        r={radius + 9}
                        fill="none"
                        stroke={c}
                        strokeWidth={5}
                        pathLength={1}
                        strokeDasharray={phase + " 1"}
                        transform="rotate(-90)"
                      />
                    </>
                  )}
                  <circle
                    r={radius * (now ? 1 + 0.08 * (1 - focus) : 1)}
                    fill={now ? c : "#102640"}
                    stroke={reached ? c : "#527190"}
                    strokeWidth={3}
                  />
                  {done ? (
                    <path
                      d="M-16 0L-5 12L18 -13"
                      stroke={c}
                      fill="none"
                      strokeWidth={7}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : (
                    <text
                      textAnchor="middle"
                      y={radius * 0.32}
                      fontSize={radius * 0.93}
                      fontWeight={800}
                      fill={now ? "#071522" : labelColor}
                    >
                      {i + 1}
                    </text>
                  )}
                </g>
                {lines.map((line, j) => (
                  <text
                    key={j}
                    x={row ? x : portrait ? 196 : 185}
                    y={
                      centerY +
                      (j - (lines.length - 1) / 2) * size * 1.17 +
                      size * 0.35
                    }
                    fill={labelColor}
                    textAnchor={row ? "middle" : "start"}
                    fontSize={size}
                    fontWeight={now ? 800 : 600}
                  >
                    {line}
                  </text>
                ))}
                {!row && reached && (
                  <text
                    x={portrait ? 196 : 708}
                    y={y + (portrait ? 44 : 13)}
                    fontWeight={now ? 650 : 500}
                    fontSize={fit(
                      description,
                      (portrait ? 36 : 37) * font,
                      w - (portrait ? 235 : 748),
                    )}
                    opacity={now ? 0.75 + 0.25 * focus : 1}
                    fill={now ? c : "#9db7d0"}
                  >
                    {description}
                  </text>
                )}
              </g>
            );
          })}
          {/* 横排只有一处解释区，用指向当前节点的缺口关联标题。切换当帧直接更换说明，
            字幕保持在外层下方，避免五个步骤的说明文字横向挤在一起。 */}
          {row && (
            <g>
              <path
                d={"M30 287 H" + (at.x - 18) + " l18 -15 l18 15 H" + (w - 30)}
                fill="none"
                stroke={c}
                strokeOpacity={0.74}
                strokeWidth={3}
              />
              <text
                x={w / 2}
                y={371 + 10 * (1 - focus)}
                textAnchor="middle"
                fill="#f4faff"
                opacity={0.82 + 0.18 * focus}
                fontWeight={680}
                fontSize={fit(steps[current].description, 49 * font, w - 90)}
              >
                {steps[current].description}
              </text>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
