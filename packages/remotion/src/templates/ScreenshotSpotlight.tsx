import React from "react";
import { Img, useCurrentFrame, useVideoConfig } from "remotion";
import { measureDisplayChars } from "@workbench/schema";
import { asset, type CardProps } from "../tokens";
import { spotlightGuide } from "./screenshotGuide";

const percent = (n: number) => n * 100 + "%";

export function ScreenshotSpotlight({
  props: p,
  layout,
  tokens,
  image,
  assetBaseUrl = "",
  transition,
  durationInFrames,
}: CardProps) {
  const frame = useCurrentFrame(),
    { width, height } = useVideoConfig();
  const portrait = height > width;
  const { box, cursor, pulse, mask, zoom, panX, panY, entrance } =
    spotlightGuide(
      frame,
      durationInFrames,
      p.focus,
      p.zoom,
      layout.entranceSpeed,
    );
  const color = layout.accentColor;
  const path = image || p.imagePath;

  // 横竖屏各自为底部逐字字幕预留空间。外层以当前 Sequence 为尺寸容器，
  // 使上半屏分屏和透明导出也能根据实际可用高度排版，不依赖浏览器窗口。
  const center = { top: 28, "upper-mid": 35, center: 41, "lower-third": 56 }[
    layout.safeArea
  ];
  const room =
    2 * Math.min(center - (portrait ? 10 : 5), (portrait ? 72 : 77) - center);
  const labelWidth = Math.max(1, measureDisplayChars(p.label));
  const fontSize = Math.min(
    (portrait ? 48 : 45) * layout.fontSizeScale,
    (width * 0.76 - 58) / (1.15 * labelWidth),
  );
  const entering = 1 - entrance;
  const radius = transition === "morph" ? 14 + 22 * entering : 14;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        containerType: "size",
        pointerEvents: "none",
        fontFamily: tokens.font,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: portrait ? "46%" : "50%",
          top: center + "%",
          display: "flex",
          alignItems: "center",
          flexDirection: "column",
          gap: "1.3cqh",
          width: "80cqw",
          color: "white",
          transform:
            "translate(-50%,-50%) translate(" +
            layout.offsetX +
            "px," +
            layout.offsetY +
            "px) scale(" +
            layout.scale +
            ")",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.4em",
            padding: "0.18em 0.43em",
            borderRadius: 12,
            fontSize: "min(" + fontSize + "px, 5.6cqh)",
            whiteSpace: "nowrap",
            lineHeight: 1.22,
            fontWeight: 680,
            textShadow: "0 1px 4px #0009",
            background: "rgba(7,14,25," + layout.bgOpacity + ")",
          }}
        >
          <span
            style={{
              width: "0.13em",
              height: "0.86em",
              borderRadius: 4,
              background: color,
            }}
          />
          {p.label}
        </div>
        {/* 仅裁切截图自身的边界。让图像按内在比例撑起父元素，避免 object-fit
            生成看不见的留白，导致 Figma 或原图中量到的归一化坐标偏移。 */}
        <div
          style={{
            position: "relative",
            overflow: "hidden",
            flexShrink: 0,
            borderRadius: radius,
            boxShadow: "0 16px 36px #0005, 0 0 0 1px #ffffff42",
            clipPath:
              transition === "wipe"
                ? "inset(0 " + 6 * entering + "% 0 0 round 14px)"
                : undefined,
            transform:
              transition === "slide_up"
                ? "translateY(" + 20 * entering + "px)"
                : transition === "zoom_in"
                  ? "scale(" + (1 - 0.045 * entering) + ")"
                  : undefined,
          }}
        >
          {path ? (
            <>
              <Img
                src={asset(assetBaseUrl, path)}
                alt={p.label}
                style={{
                  display: "block",
                  width: "auto",
                  height: "auto",
                  maxWidth: "79cqw",
                  maxHeight: room - 11 + "cqh",
                  transformOrigin: "0 0",
                  transform:
                    "translate(" +
                    percent(-panX) +
                    "," +
                    percent(-panY) +
                    ") scale(" +
                    zoom +
                    ")",
                }}
              />
              {/* 选区、光标与原图共享同一投影，但笔画不随图片放大变粗。点击之后
                  渐隐指针，只留下有明暗边界的选区，让观众看清按钮和临近控件。 */}
              <div
                style={{
                  position: "absolute",
                  left: percent(box.x),
                  top: percent(box.y),
                  width: percent(box.w),
                  height: percent(box.h),
                  boxSizing: "border-box",
                  borderRadius: 10,
                  opacity: mask,
                  border: "4px solid " + color,
                  boxShadow:
                    "inset 0 0 0 1px #0005, 0 0 0 1px #0004, 0 0 0 3200px rgba(3,9,19," +
                    layout.bgOpacity * 0.52 +
                    ")",
                }}
              />
              <div
                style={{
                  position: "absolute",
                  left: percent(cursor.x),
                  top: percent(cursor.y),
                }}
              >
                {pulse > 0 && (
                  <div
                    style={{
                      position: "absolute",
                      width: 106,
                      height: 106,
                      borderRadius: "50%",
                      border: "4px solid " + color,
                      background: color + "32",
                      opacity: pulse,
                      transform:
                        "translate(-50%,-50%) scale(" +
                        (1.17 - 0.89 * pulse) +
                        ")",
                    }}
                  />
                )}
                <svg
                  viewBox="0 0 48 60"
                  width="48"
                  height="60"
                  style={{
                    position: "absolute",
                    left: -4,
                    top: -4,
                    opacity: cursor.opacity,
                    transformOrigin: "4px 4px",
                    transform: "scale(" + (1 - 0.14 * pulse) + ")",
                    filter: "drop-shadow(0 3px 4px #0008)",
                  }}
                >
                  <path
                    d="M4 4L41 31L24 33L34 51L24 56L15 37L4 48Z"
                    stroke="white"
                    fill="#0b1524"
                    strokeWidth="3.5"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </>
          ) : (
            <div
              style={{
                display: "grid",
                placeItems: "center",
                width: "64cqw",
                height: "23cqh",
                fontSize: 34,
                background: tokens.base,
              }}
            >
              待配图
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
