import React from "react";
import {
  AbsoluteFill,
  OffthreadVideo,
  useCurrentFrame,
  Easing,
} from "remotion";
import type { SceneItem } from "@workbench/schema";
import { logScale } from "../motion";
export function ArollLayer({
  src,
  active,
}: {
  src: string;
  active: SceneItem[];
}) {
  const f = useCurrentFrame(),
    s = active.find((x) => x.kind === "aroll_camera"),
    pip = active.find((x) => x.kind === "pip_overlay");
  const split = active.some(
    (x) => x.kind === "motion_broll" && x.mode !== "fullscreen",
  );
  const k = s ? (f - s.startFrame) / (s.endFrame - s.startFrame) : 0;
  // 使用对数等比缩放替代线性插值，确保推拉镜头在视觉上速度均匀不发飘。
  const eased = s
    ? s.easing === "smooth"
      ? Easing.inOut(Easing.quad)(k)
      : 1 - (1 - k) ** 3
    : 0;
  const zoom = s
    ? logScale(s.zoomFrom, s.zoomTo, eased) *
      (s.transitionIn === "zoom_punch" ? 1 + 0.08 * (1 - k) ** 6 : 1)
    : 1;
  return (
    <AbsoluteFill
      style={{
        top: split ? "50%" : 0,
        height: split ? "50%" : "100%",
        overflow: "hidden",
      }}
    >
      <OffthreadVideo
        src={src}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: "scale(" + zoom + ")",
          filter: "brightness(" + (1 - (pip?.arollDimOpacity ?? 0)) + ")",
        }}
      />
      {s?.transitionIn === "flash" && (
        <AbsoluteFill
          style={{ background: "white", opacity: 0.45 * (1 - k) ** 12 }}
        />
      )}
    </AbsoluteFill>
  );
}
