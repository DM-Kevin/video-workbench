import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import {
  measureDisplayChars,
  type CaptionBlock,
  type VisualDirection,
} from "@workbench/schema";
import { font } from "../tokens";
export function ChineseCaptionBar({
  captions,
  direction,
}: {
  captions: CaptionBlock[];
  direction?: VisualDirection;
}) {
  const f = useCurrentFrame(),
    c = captions.find((c) => c.startFrame <= f && c.endFrame > f);
  const { width, height } = useVideoConfig();
  if (!c) return null;
  // 竖屏九宫格安全框的水平范围为 6%–86%，中心在 46%。底部为平台文案保留 20%。
  // 单行长英文可能比等效字宽更宽，给左右内边距和较宽字形额外留出余量。
  const portrait = height > width;
  const size = portrait
    ? Math.min(
        56,
        Math.floor(
          (width * 0.78 - 48) / Math.max(1, measureDisplayChars(c.text) * 1.08),
        ),
      )
    : 56;
  return (
    <div
      style={{
        position: "absolute",
        bottom: portrait ? "21%" : "12%",
        left: portrait ? "46%" : "50%",
        transform: "translateX(-50%)",
        width: "max-content",
        fontFamily: font,
        fontSize: Math.max(24, size),
        fontWeight: 800,
        color: "white",
        textShadow: "0 3px 8px black",
        background: "#040715bd",
        padding: "12px 24px",
        borderRadius: 18,
        whiteSpace: "nowrap",
      }}
    >
      {c.words.map((w) => w.word).join("") === c.text
        ? c.words.map((w, i) => (
            <span
              key={i}
              style={{
                color:
                  direction?.caption !== "plain" &&
                  ((direction?.caption !== "keywords" &&
                    f >= w.startFrame &&
                    f < w.endFrame) ||
                    c.highlightWords.includes(w.word))
                    ? (direction?.captionColor ?? "#38BDF8")
                    : "white",
              }}
            >
              {w.word}
            </span>
          ))
        : c.text}
    </div>
  );
}
