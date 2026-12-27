import React from "react";
import { renderToStaticMarkup as html } from "react-dom/server";
import { it, expect, vi } from "vitest";
import { DEFAULT_LAYOUT } from "@workbench/schema";
import {
  HookTitleCard,
  hookHighlightFrame,
} from "../src/templates/HookTitleCard";
import { STYLE_TOKENS, type CardProps } from "../src/tokens";

const state = vi.hoisted(() => ({ frame: 0, wide: false }));
vi.mock("remotion", async (original) => ({
  ...(await original<typeof import("remotion")>()),
  useCurrentFrame: () => state.frame,
  useVideoConfig: () => ({
    fps: 30,
    width: state.wide ? 1920 : 1080,
    height: state.wide ? 1080 : 1920,
  }),
  Img: ({ src }: { src: string }) => <img src={src} />,
}));
const base: CardProps = {
  tokens: STYLE_TOKENS["xiaopu-dark-vibe"],
  layout: { ...DEFAULT_LAYOUT, accentColor: "#36E3C3" },
  props: {
    badge: "口播剪辑",
    title: "人声往前移了",
    highlight: "字幕还在原位？",
    glowColor: "#056AB3",
    impact: 1,
  },
  durationInFrames: 90,
};
function frame(f: number, wide = false, overrides: Partial<CardProps> = {}) {
  state.frame = f;
  state.wide = wide;
  return html(<HookTitleCard {...base} {...overrides} />);
}
it("开场首帧直接读到主题，高亮与音效在同一帧到位，任意跳转得到相同状态", () => {
  const cover = frame(0);
  expect(cover).toContain("人声往前移了");
  expect(cover).toContain("口播剪辑");
  expect(cover).not.toMatch(/opacity:0(;|")/);
  expect(cover).not.toContain("border-radius");
  expect(cover).toContain("left:46%");
  for (const [speed, hit] of [
    ["snappy", 12],
    ["normal", 18],
    ["smooth", 24],
  ] as const) {
    const cfg = { layout: { ...base.layout, entranceSpeed: speed } };
    expect(hookHighlightFrame(90, speed)).toBe(hit);
    expect(frame(hit - 1, false, cfg)).toContain('data-emphasis="entering"');
    const impact = frame(hit, false, cfg);
    expect(impact).toContain('data-emphasis="landed"');
    expect(impact).toContain("字幕还在原位？");
    expect(frame(hit + 7, false, cfg)).not.toBe(impact);
    expect(frame(hit, false, cfg)).toBe(impact);
  }
});
it("单帧、横屏、配图和布局控件都可独立使用", () => {
  expect(hookHighlightFrame(1, "smooth")).toBe(0);
  const short = frame(0, true, {
    durationInFrames: 1,
    image: "assets/example.png",
    assetBaseUrl: "/project",
  });
  expect(short).not.toMatch(/NaN|Infinity/);
  expect(short).toContain("left:50%");
  expect(short).toContain("/project/assets/example.png");
  expect(short).toContain('data-emphasis="landed"');
  for (const change of [
    { offsetX: 40 },
    { offsetY: -20 },
    { scale: 0.78 },
    { fontSizeScale: 1.2 },
    { bgOpacity: 0.4 },
    { safeArea: "lower-third" as const },
    { accentColor: "#F59E0B" },
  ]) {
    expect(frame(5, false, { layout: { ...base.layout, ...change } })).not.toBe(
      frame(5),
    );
  }
  for (const change of [{ impact: 2 }, { glowColor: "#fdac22" }]) {
    expect(frame(5, false, { props: { ...base.props, ...change } })).not.toBe(
      frame(5),
    );
  }
});
