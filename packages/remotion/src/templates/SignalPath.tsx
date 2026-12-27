import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { measureDisplayChars, signalArrival } from "@workbench/schema";
import { approach } from "../motion";
import type { CardProps } from "../tokens";
export { signalArrival };

type Point = { x: number; y: number };
type Input = {
  title: string;
  nodes: (Point & { label: string; symbol?: string })[];
  events: { from: number; to: number; label: string; at: number }[];
};
type Curve = [Point, Point, Point, Point];
const pos = (p: Point) => p.x + " " + p.y;
const path = ([a, b, c, d]: Curve) =>
  "M" + pos(a) + " C" + pos(b) + " " + pos(c) + " " + pos(d);
const mix = (a: Point, b: Point, u: number) => ({
  x: a.x + (b.x - a.x) * u,
  y: a.y + (b.y - a.y) * u,
});
const length = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const fit = (s: string, size: number, width: number) =>
  Math.min(size, width / Math.max(1, measureDisplayChars(s) * 1.1));

// 用德卡斯特里奥算法在任意参数处裁出曲线前段。发亮的路径端点与信号包共用同一个点，
// 即使是回环也不会出现“信号走直线，拖尾走曲线”的错位。无跨帧缓存，可以倒放、跳帧。
function trace([a, b, c, d]: Curve, t: number): Curve {
  const ab = mix(a, b, t),
    bc = mix(b, c, t),
    cd = mix(c, d, t);
  const left = mix(ab, bc, t),
    right = mix(bc, cd, t);
  return [a, ab, left, mix(left, right, t)];
}

function connection(
  a: Point,
  b: Point,
  r: number,
  w: number,
  h: number,
  points: Point[],
): Curve {
  // 自检、重试等本身就是一次操作，给它保留从本节点出发再回来的独立弧线。
  if (length(a, b) < 1) {
    const dx = a.x > w / 2 ? -1 : 1;
    return [
      { x: a.x + dx * r * 0.72, y: a.y - r * 0.72 },
      { x: a.x + dx * r * 3.7, y: a.y - r * 2.4 },
      { x: a.x + dx * r * 3.7, y: a.y + r * 2.4 },
      { x: a.x + dx * r * 0.72, y: a.y + r * 0.72 },
    ];
  }
  // 首选行进方向的左侧。交换起点与终点后法线自动翻转，回传可走独立的另一条路。
  // 选择弯曲幅度时对经过其他节点、遮住名称或冲入标题区的候选线扣分。
  const dist = length(a, b),
    dx = (b.y - a.y) / dist,
    dy = (a.x - b.x) / dist;
  const amount = Math.min(r * 3.4, dist * 0.39);
  const edge = (p: Point, c: Point) =>
    mix(p, c, (r + 7) / Math.max(1, length(p, c)));
  function candidate(bend: number): Curve {
    const control = (t: number) => {
      const p = mix(a, b, t);
      return { x: p.x + dx * bend, y: p.y + dy * bend };
    };
    const u = control(0.29),
      v = control(0.71);
    return [edge(a, u), u, v, edge(b, v)];
  }
  let best = candidate(amount),
    bestScore = Infinity;
  for (const [rank, factor] of [1, 0.55, 1.48, -1, -0.55, -1.48, 0].entries()) {
    const curve = candidate(amount * factor);
    let score = rank;
    for (let i = 0; i <= 12; i++) {
      const p = trace(curve, i / 12)[3];
      if (p.x < 24 || p.x > w - 24 || p.y < h * 0.171 || p.y > h * 0.814)
        score += 100;
      for (const n of points) {
        if (n !== a && n !== b && length(p, n) < r + 24) score += 60;
        if (
          Math.abs(p.x - n.x) < r * 1.6 &&
          Math.abs(p.y - n.y - r * 1.64) < r * 0.45
        )
          score += 8;
      }
    }
    if (score < bestScore) {
      bestScore = score;
      best = curve;
    }
  }
  return best;
}

export function SignalPath({
  props,
  layout: l,
  tokens,
  durationInFrames,
  transition,
}: CardProps) {
  const { title, nodes, events } = props as Input;
  const f = useCurrentFrame(),
    { width, height } = useVideoConfig();
  const portrait = height > width,
    w = portrait ? 840 : 1520,
    h = portrait ? 1080 : 686,
    r = portrait ? 61 : 37;
  const accent = l.accentColor,
    font = l.fontSizeScale;
  // x、y 的极值仍须保留节点名、外圈及说明线的间距，对应字号上限 1.4 倍。
  const points = nodes.map(({ x, y }) => ({
    x: 136 + x * (w - 272),
    y: (portrait ? 236 : 149) + y * (portrait ? 520 : 300),
  }));
  // 事件的启动帧只来自编排。接收与声音统一使用 schema 的命中算法。
  // 为避免未开始的文字泄露后续结论，任何时刻最多展示一条正在讲解的说明。
  const ordered = [...events].sort((a, b) => a.at - b.at);
  const index = ordered.filter((e) => e.at <= f).length - 1;
  const active = ordered[index];
  const hit = active
    ? signalArrival(active.at, ordered[index + 1]?.at ?? durationInFrames)
    : 0;
  const received = !!active && f >= hit;
  const local = active ? Math.max(0, f - active.at) : 0;
  const progress = !active
    ? 0
    : received
      ? 1
      : local / Math.max(1, hit - active.at);
  const phase = progress * progress * (3 - 2 * progress);
  const release = approach(
    f,
    hit,
    Math.min(14, Math.max(1, durationInFrames - hit)),
  );
  const speed = { snappy: 10, normal: 17, smooth: 25 }[l.entranceSpeed];
  const enter = approach(f, 0, Math.min(durationInFrames, speed));
  const anchor = { top: 0, "upper-mid": 0.29, center: 0.5, "lower-third": 1 }[
    l.safeArea
  ];
  const span = portrait ? 60 : 66;
  // 每一对有向节点只画一次轨迹。相同方向多次重发会再次从起点出发，不重叠加亮。
  const edges = new Map<string, number>();
  ordered.forEach((e, i) => {
    const key = e.from + "-" + e.to;
    if (!edges.has(key) || i <= index) edges.set(key, i);
  });
  const reached = new Set(
    ordered.slice(0, Math.max(0, index)).map((e) => e.to),
  );
  const titleSize = fit(title, (portrait ? 64 : 59) * font, w - 55);
  return (
    <div
      style={{
        position: "absolute",
        left: portrait ? "46%" : "50%",
        width: portrait ? "79%" : "82%",
        top: (portrait ? 10 : 7) + span * anchor + "%",
        height: "min(" + h + "px," + span + "%)",
        transformOrigin: "50% " + anchor * 100 + "%",
        fontFamily: tokens.font,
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
      }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox={"0 0 " + w + " " + h}
        role="img"
        aria-label={title}
        style={{
          overflow: "visible",
          filter:
            "drop-shadow(0 5px 8px rgba(0,8,22," + 0.7 * l.bgOpacity + "))",
        }}
      >
        <text
          x={w / 2}
          y={portrait ? 94 : 77}
          fontWeight={850}
          fontSize={titleSize}
          textAnchor="middle"
          stroke="white"
          strokeWidth={titleSize * 0.012}
          fill="#fff"
        >
          {title}
        </text>
        <g
          transform={
            "translate(" +
            w / 2 +
            " " +
            h / 2 +
            ") scale(" +
            (1 - (1 - enter) * (transition === "zoom_in" ? 0.095 : 0.036)) +
            ") translate(" +
            -w / 2 +
            " " +
            (-h / 2 + (transition === "slide_up" ? 27 * (1 - enter) : 0)) +
            ")"
          }
        >
          {[...edges.values()]
            .sort((a, b) => Number(a === index) - Number(b === index))
            .map((i) => {
              const e = ordered[i],
                curve = connection(
                  points[e.from],
                  points[e.to],
                  r,
                  w,
                  h,
                  points,
                );
              const [, , control, end] = curve;
              const current = i === index,
                done = i < index || (current && received);
              const fragment = trace(curve, phase),
                packet = fragment[3];
              const angle =
                (Math.atan2(end.y - control.y, end.x - control.x) * 180) /
                Math.PI;
              return (
                <g key={i} strokeLinecap="round" fill="none">
                  <path
                    d={path(curve)}
                    stroke={done ? accent : "#8DAFC9"}
                    strokeWidth={done ? 5 : 3}
                    strokeDasharray={done ? undefined : "5 13"}
                    opacity={done ? 0.64 : 0.52}
                  />
                  {current && (
                    <>
                      <path
                        d={path(fragment)}
                        stroke={accent}
                        strokeWidth={18}
                        opacity={0.15}
                      />
                      <path
                        d={path(fragment)}
                        stroke={accent}
                        strokeWidth={6}
                      />
                    </>
                  )}
                  <path
                    d="M-19 -11L-2 0L-19 11"
                    transform={
                      "translate(" + pos(end) + ") rotate(" + angle + ")"
                    }
                    stroke={done || current ? accent : "#7d99b2"}
                    strokeLinejoin="round"
                    strokeWidth={5}
                  />
                  {current && !received && (
                    <g
                      data-packet={pos(packet)}
                      transform={"translate(" + pos(packet) + ")"}
                    >
                      <circle r={28} fill={accent} opacity={0.17} />
                      <circle r={17} fill={accent} opacity={0.5} />
                      <circle
                        r={10}
                        fill="white"
                        stroke={accent}
                        strokeWidth={4}
                      />
                    </g>
                  )}
                </g>
              );
            })}
          {nodes.map(({ label, symbol }, i) => {
            const dest = active?.to === i,
              landed = dest && received,
              send = active?.from === i;
            const lit = landed || (send && !received);
            const state = landed
              ? "received"
              : send
                ? "source"
                : dest
                  ? "target"
                  : reached.has(i)
                    ? "visited"
                    : "idle";
            const glyph = symbol ?? String(i + 1).padStart(2, "0");
            const size = fit(glyph, r * 0.84 * font, r * 1.54);
            const labelSize = fit(label, (portrait ? 39 : 34) * font, 239);
            return (
              <g
                data-node-state={state}
                key={i}
                transform={"translate(" + pos(points[i]) + ")"}
              >
                {landed && release < 1 && (
                  <circle
                    r={r * (1.15 + 0.59 * release)}
                    stroke={accent}
                    strokeWidth={5}
                    fill="none"
                    opacity={1 - release}
                  />
                )}
                <circle
                  r={r + 6}
                  fill="#071427"
                  fillOpacity={l.bgOpacity}
                  stroke={lit ? accent : "#5e809d"}
                  strokeOpacity={lit ? 0.56 : 0.52}
                  strokeWidth={2}
                />
                <circle
                  r={r - 3}
                  fill={lit ? accent : "#10263c"}
                  fillOpacity={lit ? 1 : l.bgOpacity}
                  stroke={lit || reached.has(i) ? accent : "#8ba7bf"}
                  strokeWidth={3}
                />
                {dest && !received && (
                  <circle
                    r={r + 6}
                    pathLength={1}
                    strokeDasharray={progress + " 1"}
                    strokeLinecap="round"
                    transform="rotate(-90)"
                    stroke={accent}
                    fill="none"
                    strokeWidth={6}
                  />
                )}
                <text
                  textAnchor="middle"
                  y={size * 0.35}
                  fontSize={size}
                  fontWeight={850}
                  fill={lit ? "#061322" : "white"}
                >
                  {glyph}
                </text>
                <text
                  textAnchor="middle"
                  y={r + (portrait ? 22 : 16) + labelSize}
                  fontSize={labelSize}
                  fontWeight={700}
                  fill={lit ? "#fff" : "#cbddeb"}
                  stroke="#08162b"
                  strokeWidth={9}
                  paintOrder="stroke"
                >
                  {label}
                </text>
              </g>
            );
          })}
        </g>
        {/* 下方横线的分段长度按事件时长分配。白色游标随镜头行进，当前段随接收状态变化；
      无边框、无底板，独立导出时舞台之外全部保留透明。 */}
        <g transform={"translate(35 " + (h - (portrait ? 154 : 113)) + ")"}>
          {ordered.map((e, i) => {
            const start = ((w - 70) * e.at) / durationInFrames;
            const end =
              ((w - 70) * (ordered[i + 1]?.at ?? durationInFrames)) /
              durationInFrames;
            return (
              <path
                key={i}
                d={"M" + start + " 0H" + Math.max(start, end - 9)}
                stroke={i <= index ? accent : "#637991"}
                strokeWidth={i === index ? 6 : 3}
              />
            );
          })}
          <circle
            cx={((w - 70) * f) / Math.max(1, durationInFrames - 1)}
            r={7}
            fill="#fff"
          />
        </g>
        {active && (
          <text
            x={w / 2}
            y={h - (portrait ? 54 : 32) + 9 * (1 - approach(local, 0, speed))}
            textAnchor="middle"
            fill={received ? accent : "#fff"}
            fontWeight={780}
            fontSize={fit(active.label, (portrait ? 49 : 44) * font, w - 40)}
          >
            {active.label}
          </text>
        )}
      </svg>
    </div>
  );
}
