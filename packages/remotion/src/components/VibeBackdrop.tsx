import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { STYLE_TOKENS } from "../tokens";
import type { VisualDirection } from "@workbench/schema";
export function VibeBackdrop({
  style = "grid",
  color = "#38BDF8",
}: {
  style?: VisualDirection["backdrop"];
  color?: string;
}) {
  const f = useCurrentFrame(),
    t = STYLE_TOKENS["xiaopu-dark-vibe"];
  // 背景由题材决定。暗场让实拍素材优先，技术图纸用稳定的标尺，避免干扰阅读。
  if (style === "solid")
    return <AbsoluteFill style={{ background: "#0b0d11" }} />;
  if (style === "studio")
    return (
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse at 48% 36%, " +
            color +
            "28,transparent 60%),#090a10",
        }}
      />
    );
  if (style === "blueprint")
    return (
      <AbsoluteFill
        style={{
          backgroundColor: "#0a1d33",
          backgroundImage:
            "linear-gradient(#9cb9db14 1px,transparent 1px),linear-gradient(90deg,#9cb9db14 1px,transparent 1px)",
          backgroundSize: "54px 54px",
        }}
      />
    );
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: t.base,
        backgroundImage:
          "radial-gradient(ellipse,transparent 35%,#02040bd9), radial-gradient(circle at " +
          (35 + 18 * Math.sin(f / 60)) +
          "% 35%,#13659280, transparent 51%),radial-gradient(circle at 84% 71%,#6634bc55, transparent 34%),linear-gradient(" +
          t.grid +
          " 1px,transparent 1px),linear-gradient(90deg," +
          t.grid +
          " 1px,transparent 1px),radial-gradient(#ffffff09 1px,transparent 1px)",
        backgroundSize: "cover,cover,cover,64px 64px,64px 64px,6px 6px",
      }}
    />
  );
}
