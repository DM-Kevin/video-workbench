import type { CommonTemplateLayout } from "./layout";
// 命中帧是荧光笔划满、重点字到达最大尺寸的时刻。镜头过短时同步压缩进入和回弹，
// 给导演使用同一函数编排点击或撞击音效。返回值是镜头内帧号，不包含场景起点。
export function hookHighlightFrame(
  durationInFrames: number,
  speed: CommonTemplateLayout["entranceSpeed"],
) {
  return Math.min(
    Math.floor((durationInFrames - 1) * 0.55),
    { snappy: 12, normal: 18, smooth: 24 }[speed],
  );
}
// activeIndex 是讲解终点。按总帧数等分到该节点，最后一步保留完整的阅读时间。
// 先乘后取整，防止在非整除时把舍入误差累加到最后一步。音效命中帧也用这个函数，
// 编排时只需加上 scene.startFrame；素材的起音预滚由 MainVideo 统一处理。
export function stepFlowHits(durationInFrames: number, activeIndex: number) {
  return Array.from({ length: activeIndex + 1 }, (_, i) =>
    Math.floor((i * durationInFrames) / (activeIndex + 1)),
  );
}
// 现有时间线固定 30fps。点击落在镜头 35% 处，长镜头最多等 1.4 秒。
// 导演将“镜头起始帧 + 本函数返回值”写入 sfxCues，声音攻击点由 MainVideo 统一补偿。
export const screenshotHitFrame = (duration: number) =>
  Math.min(Math.round(duration * 0.35), 42);

// 前 72% 用于移动，余下时间展示接收结果。音效与画面由同一个帧号触发。
export const signalArrival = (at: number, endExclusive: number) =>
  at + Math.floor(0.72 * Math.max(0, endExclusive - at - 1));
