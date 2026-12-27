import React from "react";
import { it, expect, vi } from "vitest";
import { renderToStaticMarkup as html } from "react-dom/server";
import {
  DEFAULT_LAYOUT,
  TEMPLATE_DICTIONARY,
  TemplatePropSchemas,
} from "@workbench/schema";
import { TEMPLATE_REGISTRY } from "../src/templates/registry";
import { STYLE_TOKENS } from "../src/tokens";
import { ChineseCaptionBar } from "../src/components/ChineseCaptionBar";
import {
  logScale,
  approach,
  drift,
  formatMetricValue,
} from "../src/motion";
vi.mock("remotion", async (orig) => ({
  ...(await orig<typeof import("remotion")>()),
  useCurrentFrame: () => 0,
  useVideoConfig: () => ({ fps: 30, width: 1080, height: 1920 }),
}));
it("九种模板首帧和布局", () => {
  expect(Object.keys(TEMPLATE_REGISTRY)).toHaveLength(9);
  for (const { id, exampleProps } of TEMPLATE_DICTIONARY) {
    const C = TEMPLATE_REGISTRY[id];
    const s = html(
      <C
        layout={{
          ...DEFAULT_LAYOUT,
          scale: 1.15,
          offsetX: 42,
          accentColor: "#F59E0B",
        }}
        tokens={STYLE_TOKENS["xiaopu-dark-vibe"]}
        durationInFrames={90}
        props={TemplatePropSchemas[id].parse(exampleProps)}
      />,
    );
    for (const key of ["translate(42px", "scale(1.15)", "#F59E0B"])
      expect(s).toContain(key);
    if (id === "hook_title") expect(s).not.toMatch(/opacity:0(;|")/);
  }
});
it("中文字体与当前词", () => {
  const s = html(
    <ChineseCaptionBar
      captions={[
        {
          id: "c",
          text: "你好",
          highlightWords: [],
          startFrame: 0,
          endFrame: 30,
          words: [{ wordId: "a", word: "你好", startFrame: 0, endFrame: 30 }],
        },
      ]}
    />,
  );
  expect(s).toContain("PingFang SC");
  expect(s).toContain("#38BDF8");
  expect(s).toContain("bottom:21%");
  expect(s).toContain("left:46%");
});

it("Cinetic 运动数学原语、等宽整数滚动与去 AI 装饰符", () => {
  // 对数等比缩放：中点应等于几何平均 sqrt(1 * 4) = 2，而非线性平均 2.5
  expect(logScale(1, 4, 0.5)).toBeCloseTo(2, 5);
  expect(logScale(1, 1.12, 0)).toBeCloseTo(1, 5);
  expect(logScale(1, 1.12, 1)).toBeCloseTo(1.12, 5);
  // 指数长尾进场：快进慢收且端点精确落到 0 和 1
  expect(approach(0, 0, 20)).toBe(0);
  expect(approach(20, 0, 20)).toBe(1);
  expect(approach(5, 0, 20)).toBeGreaterThan(0.6);
  // 呼吸微动非零且受振幅约束
  expect(Math.abs(drift(12, 30, 5))).toBeLessThanOrEqual(5);
  // 整数指标滚动只滚整数，小数指标保留目标小数位
  expect(formatMetricValue(300, 0.513)).toBe("154");
  expect(formatMetricValue(12.5, 0.5)).toBe("6.3");

  const metricHtml = html(
    <TEMPLATE_REGISTRY.data_metric
      layout={DEFAULT_LAYOUT}
      tokens={STYLE_TOKENS["xiaopu-dark-vibe"]}
      durationInFrames={90}
      props={TemplatePropSchemas.data_metric.parse(
        TEMPLATE_DICTIONARY.find((d) => d.id === "data_metric")!.exampleProps,
      )}
    />,
  );
  expect(metricHtml).toContain("tabular-nums");

  const hookHtml = html(
    <TEMPLATE_REGISTRY.hook_title
      layout={DEFAULT_LAYOUT}
      tokens={STYLE_TOKENS["xiaopu-dark-vibe"]}
      durationInFrames={90}
      props={TemplatePropSchemas.hook_title.parse(
        TEMPLATE_DICTIONARY.find((d) => d.id === "hook_title")!.exampleProps,
      )}
    />,
  );
  expect(hookHtml).not.toContain("✦");
});
