import { duration, type TimelineProject } from "@workbench/schema";
import { stills } from "../render/renderer";
import { ff } from "../media/ffmpeg";

/**
 * 生成 3x3 关键帧九宫格质检图：
 * 借鉴 Cinetic sheet --safe，在 9:16 竖屏模式下默认叠加抖音安全区红框（避开右侧互动栏 14% 与底部文案区 20%）。
 */
export function generateContactSheet(
  t: TimelineProject,
  d: string,
  count = 9,
  options: { safeZone?: boolean } = {},
) {
  const sampledFrames = Array.from({ length: count }, (_, i) =>
    Math.round((i * (duration(t) - 1)) / Math.max(count - 1, 1)),
  );
  const contactSheetPath = d + "/qa/contact_sheet.png",
    prefix = d + "/qa/frame";
  const isPortrait = t.meta.canvas.height > t.meta.canvas.width;
  const showSafeZone = options.safeZone ?? isPortrait;
  // 单个 360px 宽格子的抖音安全区框：左 6%、上 10%、宽 80%（避开右 14% 点赞列）、高 70%（避开底 20% 文案字幕区）
  const vfParts = ["scale=360:-2"];
  if (showSafeZone && isPortrait) {
    vfParts.push(
      "drawbox=x=iw*0.06:y=ih*0.10:w=iw*0.80:h=ih*0.70:color=red@0.65:t=2",
    );
  }
  vfParts.push("tile=3x" + Math.ceil(count / 3));

  return stills(
    t,
    d,
    sampledFrames,
    sampledFrames.map((_, i) => prefix + i + ".png"),
  ).then(async () => {
    await ff(
      "-i",
      prefix + "%d.png",
      "-vf",
      vfParts.join(","),
      "-frames:v",
      "1",
      contactSheetPath,
    );
    return { sampledFrames, contactSheetPath };
  });
}

/**
 * 借鉴 Cinetic frames.mjs joins 的转场接缝连续帧图生成器：
 * 提取最多 6 个场景切换边界（切换前 2 帧到切换后 3 帧，共 6 帧/行），
 * 拼成 6 列连续帧条用于肉眼或 Agent 排查闪屏、文字重叠与切镜错位。
 */
export async function generateJoinStrips(
  t: TimelineProject,
  d: string,
  maxJoins = 6,
) {
  const total = duration(t);
  const joinFrames = [...new Set(t.scenes.map((s) => s.startFrame))]
    .filter((f) => f > 0 && f < total)
    .sort((a, b) => a - b)
    .slice(0, maxJoins);
  const joinsPath = d + "/qa/joins_strip.png";
  if (!joinFrames.length) {
    return { joinFrames: [], joinsPath: "" };
  }
  const frames: number[] = [];
  for (const jf of joinFrames) {
    for (const delta of [-2, -1, 0, 1, 2, 3]) {
      frames.push(Math.max(0, Math.min(total - 1, jf + delta)));
    }
  }
  const prefix = d + "/qa/join_f";
  await stills(
    t,
    d,
    frames,
    frames.map((_, i) => prefix + i + ".png"),
  );
  await ff(
    "-i",
    prefix + "%d.png",
    "-vf",
    "scale=240:-2,tile=6x" + joinFrames.length,
    "-frames:v",
    "1",
    joinsPath,
  );
  return { joinFrames, joinsPath };
}
