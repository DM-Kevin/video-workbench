import type { CommonTemplateLayout } from "@workbench/schema";
import { logScale } from "../motion";

type Focus = { x: number; y: number; w: number; h: number };
const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(max, x));
function ease(f: number, start: number, end: number) {
  if (end <= start) return Number(f >= end);
  const t = clamp((f - start) / (end - start));
  return t * t * (3 - 2 * t);
}

import { screenshotHitFrame } from "@workbench/schema";
export { screenshotHitFrame };

/**
 * 所有坐标相对截图真实边界，独立于播放器像素、画布方向和预览倍率。
 * 只依据当前帧求值，渲染器任意抽帧、拖动进度、单镜头透明导出都得到同一状态。
 */
export function spotlightGuide(
  frame: number,
  duration: number,
  focus: Focus,
  requestedZoom: number,
  speed: CommonTemplateLayout["entranceSpeed"],
) {
  // 原属性面板允许单独拖动四个边界。越过图边时裁掉外侧，避免高亮框完全消失。
  const x = clamp(focus.x, 0, 0.99),
    y = clamp(focus.y, 0, 0.99);
  const w = clamp(focus.w, 0.01, 1 - x),
    h = clamp(focus.h, 0.01, 1 - y);
  const hit = screenshotHitFrame(duration);
  const beat = Math.min(
    { snappy: 16, normal: 21, smooth: 27 }[speed],
    Math.max(0, duration - 1 - hit),
  );
  const delta = frame - hit;
  // 点击后稍停，再推近。目标过宽时保住整个选区及周边，禁止为了到达倍数而裁掉按钮。
  const push = ease(delta, Math.min(2, beat * 0.1), beat);
  const limit = Math.max(1, Math.min(requestedZoom, 0.82 / Math.max(w, h)));
  const zoom = logScale(1, limit, push);
  const pan = (midpoint: number) => clamp(midpoint * zoom - 0.5, 0, zoom - 1);
  const panX = pan(x + w / 2),
    panY = pan(y + h / 2);
  const box = {
    x: x * zoom - panX,
    y: y * zoom - panY,
    w: w * zoom,
    h: h * zoom,
  };
  // 指针从空间更充足的一侧弧线切入，落点稍偏右下，避开按钮中央的文字。
  const move = ease(frame, hit * 0.29, hit);
  const targetX = box.x + box.w * 0.64,
    targetY = box.y + box.h * 0.65;
  const fade = ease(delta, 1, Math.max(2, beat * 0.72));
  const cursor = {
    x: targetX + (targetX > 0.5 ? -0.28 : 0.28) * (1 - move),
    y:
      targetY +
      (targetY > 0.5 ? -0.19 : 0.19) * (1 - move) -
      Math.min(0.07, targetY * 0.32) * Math.sin(Math.PI * move),
    opacity: ease(frame, hit * 0.22, hit * 0.4) * (1 - fade),
  };
  return {
    box,
    cursor,
    zoom,
    panX,
    panY,
    pulse: delta < 0 ? 0 : 1 - ease(delta, 0, Math.max(2, beat * 0.8)),
    mask: ease(frame, hit * 0.8, hit),
    entrance: ease(frame, 0, Math.min(hit * 0.38, beat * 0.55)),
  };
}
