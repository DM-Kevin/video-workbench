import React from "react";
import {
  useCurrentFrame,
  useVideoConfig,
  Img,
  spring,
} from "remotion";
import { asset, type CardProps } from "../tokens";
import { approach, drift, logScale } from "../motion";
export function card(
  render: (
    p: any,
    color: string,
    frame: number,
    progress: number,
    base: string,
  ) => React.ReactNode,
): React.FC<CardProps> {
  return function Card({
    layout: l,
    props: p,
    tokens,
    assetBaseUrl = "",
    image,
    transition,
    durationInFrames,
  }) {
    const f = useCurrentFrame(),
      { fps } = useVideoConfig(),
      c = l.accentColor;
    // 融合弹簧与指数长尾进场曲线，避免生硬急停；首帧始终可见，停留期保持微弱呼吸防死静帧。
    const enterDur = Math.min(
      durationInFrames,
      { snappy: 12, normal: 20, smooth: 30 }[l.entranceSpeed],
    );
    const sp = spring({
      fps,
      frame: f,
      config: { damping: 16, stiffness: 140 },
      durationInFrames: enterDur,
    });
    const exp = approach(f, 0, enterDur);
    const k = Math.min(1, sp * 0.45 + exp * 0.55);
    const y = { top: 22, center: 50, "upper-mid": 35, "lower-third": 68 }[
      l.safeArea
    ];
    const startScale =
      1 - (p.impact ?? 1) * (transition === "zoom_in" ? 0.16 : 0.06);
    const size = logScale(startScale, 1, k);
    return (
      <div
        style={{
          position: "absolute",
          top: y + "%",
          left: "50%",
          width: "84%",
          maxWidth: 1000,
          transform:
            "translate(-50%,-50%) translate(" +
            l.offsetX +
            "px," +
            l.offsetY +
            "px) scale(" +
            l.scale +
            ")",
          fontFamily: tokens.font,
          color: "white",
          fontSize: 58 * l.fontSizeScale,
          fontWeight: 750,
          lineHeight: 1.35,
          textAlign: "center",
          overflowWrap: "anywhere",
        }}
      >
        <div
          style={{
            padding: 46,
            border: tokens.glass,
            borderRadius: transition === "morph" ? 44 + 90 * (1 - k) : 44,
            background:
              "linear-gradient(145deg," +
              c +
              "19,transparent),rgba(10,19,38," +
              l.bgOpacity +
              ")",
            boxShadow:
              "0 36px 85px #0008,inset 0 2px 0 #ffffff26,0 0 110px " +
              (p.glowColor ?? c) +
              "44",
            transform:
              "scale(" +
              size +
              ") translateY(" +
              ((transition === "slide_up" ? 110 * (1 - k) : 0) +
                drift(f, fps, 6)) +
              "px)",
            clipPath:
              transition === "wipe"
                ? "inset(0 " + Math.max(0, 30 * (1 - k)) + "% 0 0)"
                : undefined,
          }}
        >
          <div
            style={{
              height: 7,
              width: 110,
              background: c,
              borderRadius: 8,
              margin: "0 auto 34px",
              boxShadow: "0 0 25px " + c,
            }}
          />
          {image && !("imagePath" in p) && (
            <Img
              src={asset(assetBaseUrl, image)}
              style={{ width: "100%", maxHeight: 430, objectFit: "contain" }}
            />
          )}
          {render(p, c, f, k, assetBaseUrl)}
        </div>
      </div>
    );
  };
}
export const shine = (color: string): React.CSSProperties => ({
  background: "linear-gradient(115deg,#fff," + color + " 72%)",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 6px 18px " + color + "50)",
  fontSize: "1.45em",
  fontWeight: 900,
});
