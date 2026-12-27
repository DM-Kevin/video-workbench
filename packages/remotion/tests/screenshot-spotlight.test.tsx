import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LAYOUT } from "@workbench/schema";
import { STYLE_TOKENS } from "../src/tokens";
import {
  screenshotHitFrame,
  spotlightGuide,
} from "../src/templates/screenshotGuide";
import { ScreenshotSpotlight } from "../src/templates/ScreenshotSpotlight";

const frame = vi.hoisted(() => ({ at: 42, width: 1080, height: 1920 }));
vi.mock("remotion", () => ({
  useCurrentFrame: () => frame.at,
  useVideoConfig: () => ({ fps: 30, width: frame.width, height: frame.height }),
  Img: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} />,
}));
const focus = { x: 0.32, y: 0.2, w: 0.16, h: 0.12 };
const guide = (f: number) => spotlightGuide(f, 120, focus, 2, "normal");

describe("截图操作导视", () => {
  it("先展示整幅图，再移动指针、命中目标、放大稳读", () => {
    expect(guide(0).zoom).toBe(1);
    expect(guide(0).cursor.opacity).toBe(0);
    expect(guide(0).mask).toBe(0);
    expect(guide(25).cursor.opacity).toBeGreaterThan(0);
    expect(guide(25).cursor.x).not.toBe(guide(42).cursor.x);
    expect(screenshotHitFrame(120)).toBe(42);
    expect(guide(41).pulse).toBe(0);
    const hit = guide(42);
    expect(hit.pulse).toBe(1);
    expect(hit.cursor.x).toBeGreaterThan(focus.x);
    expect(hit.cursor.x).toBeLessThan(focus.x + focus.w);
    expect(hit.cursor.y).toBeGreaterThan(focus.y);
    expect(hit.cursor.y).toBeLessThan(focus.y + focus.h);
    expect(hit.zoom).toBe(1);
    expect(guide(54).zoom).toBeGreaterThan(1);
    expect(guide(88).zoom).toBe(2);
    expect(guide(88).cursor.opacity).toBe(0);
    expect(guide(88)).toEqual(guide(119));
  });
  it("任意帧可直接求值，短镜头也不越界，不同速度保持同一命中帧", () => {
    for (const duration of [1, 2, 7, 30, 90, 120, 210]) {
      const hit = screenshotHitFrame(duration);
      expect(hit).toBeLessThan(duration);
      for (const speed of ["snappy", "normal", "smooth"] as const) {
        expect(spotlightGuide(hit, duration, focus, 1, speed).pulse).toBe(1);
        expect(spotlightGuide(hit, duration, focus, 1, speed).zoom).toBe(1);
      }
    }
  });
  it("靠边目标、超大选区和越界输入都保留可见范围", () => {
    for (const f of [
      { x: 0.96, y: 0.95, w: 0.1, h: 0.1 },
      { x: 1, y: 1, w: 1, h: 0.2 },
      { x: 0.01, y: 0, w: 0.81, h: 0.3 },
      { x: 0, y: 0, w: 1, h: 1 },
    ]) {
      const { box, zoom, panX, panY } = spotlightGuide(90, 120, f, 3, "normal");
      expect(box.x).toBeGreaterThanOrEqual(-1e-8);
      expect(box.y).toBeGreaterThanOrEqual(-1e-8);
      expect(box.x + box.w).toBeLessThanOrEqual(1 + 1e-8);
      expect(box.y + box.h).toBeLessThanOrEqual(1 + 1e-8);
      expect(Math.min(box.w, box.h)).toBeGreaterThan(0);
      expect(Math.min(panX, panY)).toBeGreaterThanOrEqual(0);
      expect(Math.max(panX, panY)).toBeLessThanOrEqual(zoom - 1);
    }
  });
  it.each([
    [1080, 1920],
    [1920, 1080],
  ])("真实截图保留原比例和布局控制 %i×%i", (width, height) => {
    Object.assign(frame, { width, height });
    const html = renderToStaticMarkup(
      <ScreenshotSpotlight
        props={{
          focus,
          zoom: 2,
          label: "选择导出范围",
          imagePath: "assets/source.png",
        }}
        layout={{
          ...DEFAULT_LAYOUT,
          offsetX: 27,
          scale: 1.1,
          accentColor: "#ABC123",
        }}
        durationInFrames={120}
        tokens={STYLE_TOKENS["xiaopu-dark-vibe"]}
        assetBaseUrl="/demo"
      />,
    );
    expect(html).toContain('src="/demo/assets/source.png"');
    expect(html).toContain("选择导出范围");
    expect(html).toContain("translate(27px");
    expect(html).toContain("scale(1.1)");
    expect(html).toContain("#ABC123");
    expect(html).toContain("max-height:");
    expect(html).toContain("height:auto");
    expect(html).not.toMatch(/NaN|Infinity|➤/);
  });
});
