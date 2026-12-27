#!/usr/bin/env node
import { readFileSync } from "node:fs";

// 只算给定动作的时机，不改时间线，也不根据口播替导演决定镜头或效果。
const usage =
  "node scripts/cue.mjs timeline.json (--word 词ID | --frame 帧号) --lead 帧数 --settle 帧数 --hold 帧数 [--scene 镜头ID]";
const validFrame = (n) => Number.isSafeInteger(n) && n >= 0;
function unique(items, name) {
  if (items.length !== 1)
    throw Error(name + (items.length ? "重复" : "不存在"));
  return items[0];
}
function calculate([file, ...args]) {
  if (!file || file.startsWith("--") || args.length % 2) throw Error(usage);
  const o = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i],
      value = args[i + 1];
    if (
      !/^--(word|frame|scene|lead|settle|hold)$/.test(key) ||
      !value.trim() ||
      value.startsWith("--")
    )
      throw Error(usage);
    if (key in o) throw Error("重复参数 " + key);
    o[key] = value;
  }
  if (!!o["--word"] === !!o["--frame"]) throw Error(usage);
  function frames(key) {
    if (!/^\d+$/.test(o[key]) || !validFrame(Number(o[key])))
      throw Error(key + " 需要非负整数");
    return Number(o[key]);
  }
  const lead = frames("--lead"),
    settle = frames("--settle"),
    hold = frames("--hold");
  const t = JSON.parse(readFileSync(file, "utf8"));
  // 独立合成只需顶层 fps 和 durationInFrames。旧时间线可继续提供嵌套的画布和粗剪信息。
  // 只有旧格式保留原先的帧率缺省值，不能在新合成未指定帧率时默认为 30。
  const fps =
    t.fps ??
    t.meta?.canvas?.fps ??
    (t.durationInFrames === undefined ? 30 : undefined);
  if (!Number.isFinite(fps) || fps <= 0) throw Error("帧率须为正数");
  const word = o["--word"],
    sceneId = o["--scene"],
    scenes = t.scenes ?? [];
  // 直接指定命中帧时无需读取或构造字幕。顶层 words 与旧字幕若重复声明同一编号则拒绝猜测。
  let hit;
  if (word) {
    const words = t.words ?? [];
    if (!Array.isArray(words)) throw Error("words 须为词锚点数组");
    const anchors = words.concat(
      (t.captions ?? []).flatMap((c) => c.words ?? []),
    );
    hit = unique(
      anchors.filter((w) => (w.wordId ?? w.id) === word),
      "词锚点 " + word,
    ).startFrame;
  } else {
    hit = frames("--frame");
  }
  if (!validFrame(hit)) throw Error("命中帧无效");
  // 旧时间线按锁剪后的时长计算。未指定镜头时只检查全局，不猜重叠层的归属。
  const total =
    t.durationInFrames ??
    t.source?.cutSegments?.at(-1)?.outEndFrame ??
    Math.max(0, ...scenes.map((s) => s.endFrame));
  if (!validFrame(total) || !total)
    throw Error(
      "无法确定总时长，请提供正整数 durationInFrames 或有效的粗剪区间、镜头",
    );
  const scene =
    sceneId &&
    unique(
      scenes.filter((s) => s.id === sceneId),
      "镜头 " + sceneId,
    );
  const lo = scene ? scene.startFrame : 0,
    hi = scene ? scene.endFrame : total;
  if (!validFrame(lo) || !validFrame(hi) || lo >= hi || hi > total)
    throw Error("镜头区间无效或超出全片");
  // 左闭右开区间要包含收稳当帧。即使没有额外停留，也不能把最后一个状态剪掉。
  const start = hit - lead,
    settled = hit + settle,
    endExclusive = settled + Math.max(1, hold);
  if (!validFrame(endExclusive)) throw Error("帧号过大");
  const global = { start, hit, settled, endExclusive };
  const map = (fn) =>
    Object.fromEntries(Object.entries(global).map(([key, f]) => [key, fn(f)]));
  // 负偏移和越界值按原数返回，避免把不可能完成的动作伪装成可用结果。
  const issues = [];
  if (hit < lo || hit >= hi) issues.push("命中帧越界");
  if (start < lo) issues.push("前置空间不足 " + (lo - start) + " 帧");
  if (endExclusive > hi)
    issues.push("收稳或阅读空间不足 " + (endExclusive - hi) + " 帧");
  // 复看的是全片中真实存在的画面，可包含指定镜头前后的接缝。
  const reviewFrames = [
    ...new Set([start, hit - 1, hit, hit + 1, settled, endExclusive - 1]),
  ]
    .filter((f) => f >= 0 && f < total)
    .sort((a, b) => a - b);
  return {
    ok: !issues.length,
    fps,
    global,
    seconds: map((f) => f / fps),
    ...(scene ? { sceneId, local: map((f) => f - lo) } : {}),
    bounds: { start: lo, endExclusive: hi },
    reviewFrames,
    issues,
  };
}
try {
  const result = calculate(process.argv.slice(2));
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 2;
}
