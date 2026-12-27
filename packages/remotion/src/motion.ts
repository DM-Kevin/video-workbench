/**
 * 借鉴 Cinetic 的确定性运动数学原语：
 * - 所有函数仅依赖当前帧/进度，无副作用、可任意帧随机跳转；
 * - 用于消除传统线性插值带来的“发飘、急停、幻灯片感”。
 */

/**
 * 对数等比缩放（几何插值）：
 * 原因：线性插值在缩放镜头时视觉速率前半段快、后半段慢；使用对数等比缩放可让每一帧的相对放大倍数恒定。
 */
export function logScale(from: number, to: number, t: number): number {
  const p = Math.min(1, Math.max(0, t));
  if (from <= 0 || to <= 0) return from + (to - from) * p;
  return from * Math.pow(to / from, p);
}

/**
 * 指数长尾进场曲线：
 * 原因：比普通二次/三次缓动拥有更干脆的启动与更柔和的收尾，杜绝“一动一停”的生硬感。
 * 端点严格归一化到 [0, 1]，确保在 start 处为 0、在 start + dur 处精确落到 1。
 */
export function approach(
  frame: number,
  start: number,
  dur: number,
  rate = 5.5,
): number {
  if (dur <= 0) return frame >= start ? 1 : 0;
  const p = Math.min(1, Math.max(0, (frame - start) / dur));
  if (p === 0 || p === 1) return p;
  const denom = 1 - Math.exp(-rate);
  return (1 - Math.exp(-rate * p)) / denom;
}

/**
 * 停留期微弱呼吸位移（像素）：
 * 原因：防止镜头在文字阅读停留期内出现连续死静帧，同时振幅足够克制不干扰阅读焦点。
 */
export function drift(frame: number, fps: number, amplitudePx = 6): number {
  return Math.sin((frame / Math.max(1, fps)) * Math.PI * 0.9) * amplitudePx;
}

/**
 * 指标数值格式化：
 * 原因：整数指标在滚动动画中途若强制保留两位小数，会造成视觉抖动和“半截数字”廉价感；
 * 按目标值原有小数位数对齐格式化，确保整数只滚整数、小数保持稳定精度。
 */
export function formatMetricValue(target: number, progress: number): string {
  const p = Math.min(1, Math.max(0, progress));
  const current = target * p;
  const str = String(target);
  const dot = str.indexOf(".");
  const decimals = dot >= 0 ? Math.min(2, str.length - dot - 1) : 0;
  return decimals === 0
    ? String(Math.round(current))
    : current.toFixed(decimals);
}
