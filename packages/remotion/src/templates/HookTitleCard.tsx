import React from "react";
import { Img, useCurrentFrame, useVideoConfig } from "remotion";
import {
  measureDisplayChars,
  type CommonTemplateLayout,
} from "@workbench/schema";
import { approach } from "../motion";
import { asset, type CardProps } from "../tokens";

import { hookHighlightFrame } from "@workbench/schema";
export { hookHighlightFrame };

// 导演可以任选强调色。浅底用深色字，深底用白字，在导出透明通道时也无需依赖画布颜色。
function ink(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 132 ? "#06131E" : "#FFFFFF";
}

// 标题是可编辑的原文，不用逐字符裁切或浏览器自动换行。SVG 先约束占宽，
// 再适当压窄长句的字面，让 6–10 字中文能在手机上保留足够的字高。
function metrics(text: string, size: number, maxWidth: number) {
  const units = Math.max(1, measureDisplayChars(text));
  return {
    fontSize: Math.min(size, (maxWidth * 1.42) / units),
    textLength: Math.min(maxWidth, units * size),
    lengthAdjust: "spacingAndGlyphs" as const,
  };
}

export function HookTitleCard({
  layout: l,
  props: p,
  image,
  assetBaseUrl = "",
  tokens,
  durationInFrames,
  transition,
}: CardProps) {
  const f = useCurrentFrame(),
    { width, height } = useVideoConfig();
  const portrait = height > width;
  const hit = hookHighlightFrame(durationInFrames, l.entranceSpeed);
  const enter = approach(f, 0, hit, 4);
  const travel = hit ? Math.min(1, f / hit) : 1;
  const sweep = travel * travel * (3 - 2 * travel);
  const settle = approach(f, hit, Math.min(7, durationInFrames - 1 - hit), 3);
  const impact = p.impact ?? 1;
  const punch =
    1 + impact * (0.038 * travel * (1 - settle) - 0.09 * (1 - travel));
  const c = l.accentColor,
    glow = p.glowColor ?? c;
  // 横屏配图置于右侧，竖屏配图单独占下方空间。透明导出时没有整块底色，
  // 仅保留文字的局部投影、落笔笔触和配图本身。
  const compact = portrait || !!image;
  const w = compact ? 840 : 1520,
    h = compact ? 720 : 705;
  const middle = w / 2,
    keyY = 420;
  const anchor = { top: 0, "upper-mid": 0.29, center: 0.5, "lower-third": 1 }[
    l.safeArea
  ];
  const safeHeight = portrait ? 60 : 66;
  // 短句不会触发按字宽缩小。字号超过基准时减缓增长，给斜切笔触的最高点、
  // 双倍冲击的回弹和下沿声轨同时留空间，避免横屏大字遮住相邻行。
  const typeScale =
    l.fontSizeScale <= 1 ? l.fontSizeScale : 1 + 0.36 * (l.fontSizeScale - 1);
  const badge = metrics(p.badge, 44 * typeScale, w * 0.56);
  const title = metrics(p.title, (compact ? 126 : 129) * typeScale, w - 96);
  const emphasis = metrics(p.highlight, 136 * typeScale, w - 143);
  const ribbon = emphasis.fontSize * 0.615 + 15;
  const angle = compact ? -4 : -2.35;
  // 同一位置的空心字和实心字叠印。扫过之处立即反白或反黑，避免一帧内叠出两条错位标题。
  const word = {
    ...emphasis,
    x: 0,
    y: emphasis.fontSize * 0.36,
    textAnchor: "middle" as const,
    fontWeight: 900,
  };
  const left = middle - 47;
  const stroke =
    "M" +
    (-left + 18) +
    " " +
    (-ribbon + 5) +
    " L" +
    (left + 6) +
    " " +
    -ribbon +
    " L" +
    (left - 14) +
    " " +
    (ribbon - 6) +
    " L" +
    (-left - 8) +
    " " +
    ribbon +
    "Z";
  return (
    <div
      style={{
        position: "absolute",
        left: portrait ? "46%" : "50%",
        width: portrait ? "79%" : "82%",
        top: (portrait ? 11 : 7) + anchor * safeHeight + "%",
        height:
          "min(" + (portrait && image ? 1110 : h) + "px," + safeHeight + "%)",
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
        display: "flex",
        flexDirection: portrait ? "column" : "row",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: tokens.font,
        pointerEvents: "none",
      }}
    >
      <svg
        role="img"
        aria-label={p.badge + "　" + p.title + "　" + p.highlight}
        width={!portrait && image ? "58%" : "100%"}
        height={portrait && image ? "65%" : "100%"}
        viewBox={"0 0 " + w + " " + h}
        style={{
          overflow: "visible",
          filter:
            "drop-shadow(0 8px 12px rgba(0,8,25," + l.bgOpacity * 0.75 + "))",
        }}
      >
        <g
          transform={
            "translate(" +
            middle +
            " " +
            h / 2 +
            ") scale(" +
            (transition === "zoom_in" ? 1 - 0.105 * (1 - enter) : 1) +
            ") translate(" +
            -middle +
            " " +
            (-h / 2 + (transition === "slide_up" ? 41 * (1 - enter) : 0)) +
            ")"
          }
        >
          {/* 角标用两道剪切标记和对齐线，不另加胶囊框；首帧即可读清类别与主句。 */}
          <g transform={"translate(48 " + (compact ? 82 : 63) + ")"} fill={c}>
            <path d="M0 10L19 -34H34L15 10ZM25 10L44 -34H59L40 10Z" />
            <text {...badge} x={81} y={4} fontWeight={750}>
              {p.badge}
            </text>
            <line
              x1={badge.textLength + 117}
              x2={w - 102}
              y1={-13}
              y2={-13}
              stroke={c}
              strokeOpacity={0.57}
              strokeWidth={3}
            />
            <path
              transform={"translate(" + (w - 104) + " -13)"}
              d="M-27 -11L-5 0L-27 11"
              fill="none"
              stroke={c}
              strokeWidth={5}
            />
          </g>
          <text
            {...title}
            x={middle}
            y={(compact ? 240 : 230) + 19 * (1 - enter)}
            textAnchor="middle"
            fill="white"
            stroke="#fff"
            strokeWidth={title.fontSize * 0.022}
            fontWeight={900}
            transform={
              "translate(" +
              middle +
              " 0) skewX(" +
              -4 * (1 - enter) +
              ") translate(" +
              -middle +
              " 0)"
            }
          >
            {p.title}
          </text>
          <g
            data-emphasis={f < hit ? "entering" : "landed"}
            transform={
              "translate(" +
              middle +
              " " +
              keyY +
              ") rotate(" +
              (angle + (transition === "morph" ? 5 * (1 - enter) : 0)) +
              ") scale(" +
              punch +
              ")"
            }
          >
            <text
              {...word}
              fill="#071525"
              fillOpacity={0.45}
              stroke={c}
              strokeWidth={2.6}
            >
              {p.highlight}
            </text>
            {/* 通过嵌套 SVG 的视口裁切笔锋，避免同时出现多个模板时发生 clipPath 编号冲突。 */}
            {sweep > 0 && (
              <svg
                x={-middle}
                y={-175}
                width={w * (transition === "wipe" ? travel : sweep)}
                height={350}
                overflow="hidden"
              >
                <g transform={"translate(" + middle + " 175)"}>
                  <path
                    d={stroke}
                    fill={glow}
                    opacity={0.66}
                    transform="translate(0 11)"
                  />
                  <path d={stroke} fill={c} />
                  <text
                    {...word}
                    fill={ink(c)}
                    stroke={ink(c)}
                    strokeWidth={emphasis.fontSize * 0.022}
                  >
                    {p.highlight}
                  </text>
                </g>
              </svg>
            )}
          </g>
          {/* 片头下方是一条与讲解同向推进的声轨，游标位置始终由镜头时间决定。
            使用固定的波形轮廓作为剪辑标识，不声称它是用户原声的实测波形。 */}
          <g transform={"translate(50 " + (h - 65) + ")"}>
            {Array.from({ length: compact ? 62 : 108 }, (_, i) => {
              const u = i / (compact ? 61 : 107),
                x = u * (w - 100);
              const amp =
                3 +
                27 *
                  Math.pow(Math.sin(14 * u + 0.8), 2) *
                  (0.42 + 0.58 * Math.cos(i * 1.76) ** 2);
              return (
                <path
                  key={i}
                  d={"M" + x + " " + -amp + "V" + amp}
                  strokeWidth={6}
                  strokeLinecap="round"
                  stroke={
                    u <= f / Math.max(1, durationInFrames - 1) ? c : "#93aeca"
                  }
                  opacity={0.8}
                />
              );
            })}
            <path
              d="M-9 -41H9L0 -27ZM0 -32V39"
              transform={
                "translate(" +
                ((w - 100) * f) / Math.max(1, durationInFrames - 1) +
                " 0)"
              }
              stroke="#fff"
              strokeWidth={4}
              fill="#fff"
            />
          </g>
        </g>
      </svg>
      {image && (
        <Img
          src={asset(assetBaseUrl, image)}
          style={{
            width: portrait ? "88%" : "42%",
            height: portrait ? "35%" : "94%",
            objectFit: "contain",
          }}
        />
      )}
    </div>
  );
}
