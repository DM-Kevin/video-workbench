import React from "react";
import { expect, it, vi } from "vitest";
import { renderToStaticMarkup as html } from "react-dom/server";
import { DEFAULT_LAYOUT, type CommonTemplateLayout } from "@workbench/schema";
import {
  StepFlowDiagram,
  stepFlowHits,
} from "../src/templates/StepFlowDiagram";
import { STYLE_TOKENS } from "../src/tokens";

const clock = vi.hoisted(() => ({ frame: 0, width: 1080, height: 1920 }));
vi.mock("remotion", async (original) => ({
  ...(await original<typeof import("remotion")>()),
  useCurrentFrame: () => clock.frame,
  useVideoConfig: () => ({ fps: 30, width: clock.width, height: clock.height }),
}));
const steps = ["选文件", "识别内容", "按类归档", "抽查原件", "交付"].map(
  (title, i) => ({ title, description: "说明" + (i + 1) }),
);
function draw(
  f: number,
  options: {
    duration?: number;
    count?: number;
    target?: number;
    row?: boolean;
    wide?: boolean;
    layout?: Partial<CommonTemplateLayout>;
  } = {},
) {
  clock.frame = f;
  clock.width = options.wide ? 1920 : 1080;
  clock.height = options.wide ? 1080 : 1920;
  return html(
    <StepFlowDiagram
      props={{
        steps: steps.slice(0, options.count ?? 3),
        direction: options.row ? "row" : "column",
        activeIndex: options.target ?? 2,
      }}
      layout={{ ...DEFAULT_LAYOUT, ...options.layout }}
      durationInFrames={options.duration ?? 90}
      tokens={STYLE_TOKENS["xiaopu-dark-vibe"]}
    />,
  );
}

it("音效与状态使用同一组镜头局部帧，第一个节点首帧可读，未到达的节点不提前展示结果", () => {
  expect(stepFlowHits(101, 2)).toEqual([0, 33, 67]);
  expect(stepFlowHits(90, 0)).toEqual([0]);
  const start = draw(0);
  expect(start).toContain('data-step-state="current"');
  expect(start).toContain("说明1");
  expect(start).not.toContain("说明2");
  expect(draw(29)).not.toContain("说明2");
  expect(draw(30)).toContain("说明2");
  expect(draw(59)).not.toContain("说明3");
  expect(draw(60)).toContain("说明3");
  expect(draw(89).match(/data-step-state="done"/g)).toHaveLength(2);
});
it("连接线上信号在两个节点之间实际移动，抵达后消失，不能越过指定讲解终点", () => {
  const partial = { count: 5, target: 1, duration: 120 };
  expect(draw(0, partial)).not.toContain("data-signal");
  const pos = (f: number) =>
    draw(f, partial).match(/data-signal="([0-9.]+)"/)?.[1];
  expect(Number(pos(54))).toBeGreaterThan(Number(pos(45)));
  for (const f of [60, 91, 119]) {
    const out = draw(f, partial);
    expect(out).not.toContain("data-signal");
    expect(out).not.toContain("说明3");
    expect(out.match(/data-step-state="pending"/g)).toHaveLength(3);
  }
});
it("横竖画布、横纵流向和短镜头可独立切换；逐帧回跳可重现，布局控件仍绑定", () => {
  for (const row of [true, false])
    for (const wide of [true, false]) {
      const config = { row, wide, count: 5, target: 4, duration: 107 };
      const prior = draw(42, config);
      draw(91, config);
      expect(draw(42, config)).toBe(prior);
      expect(prior).not.toMatch(/NaN|Infinity/);
      expect(prior).toContain(wide ? "left:50%" : "left:46%");
      expect(prior).toContain(
        row ? 'data-direction="row"' : 'data-direction="column"',
      );
      expect(draw(106, config)).toContain("说明5");
    }
  const one = draw(0, { duration: 1, count: 5, target: 4 });
  expect(one).toContain("说明5");
  expect(one).not.toMatch(/NaN|Infinity/);
  const sample = draw(4, {
    layout: {
      offsetX: 10,
      offsetY: -50,
      scale: 1.1,
      accentColor: "#FAC235",
      safeArea: "top",
      bgOpacity: 0.3,
    },
  });
  for (const value of [
    "translate(10px,-50px)",
    "scale(1.1)",
    "#FAC235",
    'fill-opacity="0.3"',
  ])
    expect(sample).toContain(value);
  expect(draw(4, { layout: { fontSizeScale: 1.2 } })).not.toBe(draw(4));
  expect(draw(4, { layout: { entranceSpeed: "smooth" } })).not.toBe(draw(4));
});
