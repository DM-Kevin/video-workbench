import React from "react";
import { expect, it, vi } from "vitest";
import { renderToStaticMarkup as html } from "react-dom/server";
import { DEFAULT_LAYOUT } from "@workbench/schema";
import { STYLE_TOKENS } from "../src/tokens";
import { SignalPath, signalArrival } from "../src/templates/SignalPath";
const timer = vi.hoisted(() => ({ frame: 0, wide: false }));
vi.mock("remotion", async (orig) => ({
  ...(await orig<typeof import("remotion")>()),
  useCurrentFrame: () => timer.frame,
  useVideoConfig: () => ({
    fps: 30,
    width: timer.wide ? 1920 : 1080,
    height: timer.wide ? 1080 : 1920,
  }),
}));
const props = {
  title: "信息怎样往返",
  nodes: [
    { label: "发送端", x: 0, y: 0, symbol: "A" },
    { label: "接收端", x: 1, y: 1, symbol: "B" },
  ],
  events: [
    { from: 0, to: 1, label: "发出请求", at: 0 },
    { from: 1, to: 0, label: "回传结果", at: 45 },
  ],
};
function draw(f: number, wide = false, events = props.events) {
  timer.frame = f;
  timer.wide = wide;
  return html(
    <SignalPath
      props={{ ...props, events }}
      layout={{ ...DEFAULT_LAYOUT, accentColor: "#36E3C3" }}
      durationInFrames={90}
      tokens={STYLE_TOKENS["xiaopu-dark-vibe"]}
    />,
  );
}
it("贝塞尔传递轨迹按局部时码推进，接收前不能亮起成功态，反向事件独立切换", () => {
  const arrival = signalArrival(0, 45);
  expect(arrival).toBe(31);
  expect(draw(0)).toContain("发出请求");
  expect(draw(0)).not.toContain("回传结果");
  const before = draw(arrival - 1);
  expect(before).not.toContain('data-node-state="received"');
  expect(draw(arrival)).toContain('data-node-state="received"');
  expect(draw(45)).toContain("回传结果");
  expect(draw(45)).not.toContain("发出请求");
  const packet = (f: number) => draw(f).match(/data-packet="([^"]+)"/)?.[1];
  expect(packet(10)).toBeDefined();
  expect(packet(10)).not.toBe(packet(20));
  expect(draw(arrival - 1)).toBe(before);
});
it("首次启动前保留标题，兼容横屏、单帧、自环和逆序输入", () => {
  for (const wide of [true, false]) {
    const events = [
      { from: 0, to: 0, label: "复核", at: 89 },
      { from: 1, to: 0, label: "反馈", at: 4 },
    ];
    const first = draw(0, wide, events);
    expect(first).toContain("信息怎样往返");
    expect(first).not.toContain("反馈");
    expect(first).toContain(wide ? "left:50%" : "left:46%");
    expect(draw(4, wide, events)).toContain("反馈");
    const last = draw(89, wide, events);
    expect(last).toContain("复核");
    expect(last).toContain('data-node-state="received"');
    expect(last).not.toMatch(/NaN|Infinity/);
    expect(last).toContain("#36E3C3");
  }
});
