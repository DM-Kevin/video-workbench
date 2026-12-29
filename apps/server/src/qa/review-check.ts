import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import type { ReviewCheck } from "@workbench/schema";
import { probeVideo, run } from "../media/ffmpeg";
import { videoDurationSec } from "./rules-validator";

// 逐块计算，不把一整期视频读进内存。导出时重新核对，避免用旧体检结果放行被替换的 MP4。
export async function reviewDigest(path: string) {
  const hash = createHash("sha256");
  for await (const block of createReadStream(path)) hash.update(block);
  return hash.digest("hex");
}

export async function inspectDelivery(
  path: string,
  target?: number,
): Promise<ReviewCheck> {
  const durationSec = videoDurationSec(path);
  if (target !== undefined && Math.abs(durationSec - target) > 0.12)
    throw Error(
      "请提交约 " +
        target.toFixed(2) +
        " 秒的有声样片，当前视频轨为 " +
        durationSec.toFixed(2) +
        " 秒",
    );
  const info = await probeVideo(path);
  if (!info.hasAudio) throw Error("审片需要带声音的 MP4，请连同口播一起提交");
  // 一次解码同时检查静音和黑场。只把可疑区间提供给人复听，不把停顿、留白或风格判成剪辑错误。
  const { stderr } = await run(
    "ffmpeg",
    [
      "-nostdin",
      "-hide_banner",
      "-nostats",
      "-xerror",
      "-protocol_whitelist",
      "file",
      "-f",
      "mov",
      "-i",
      path,
      "-map",
      "0:V:0",
      "-map",
      "0:a:0",
      "-vf",
      "scale=320:-2,blackdetect=d=0.35:pix_th=0.05",
      "-af",
      "silencedetect=n=-46dB:d=1.25,volumedetect",
      "-f",
      "null",
      "-",
    ],
    { maxBuffer: 8e6 },
  );
  const findings: ReviewCheck["findings"] = [];
  const peak = stderr.match(/max_volume:\s+(-?[\d.]+) dB/);
  const peakDb = peak ? Number(peak[1]) : null;
  if (peakDb === null || peakDb <= -85)
    throw Error("未检出可听声音，请检查口播音轨");
  if (peakDb >= -0.1)
    findings.push({ timeSec: 0, label: "峰值接近 0 dB，复听有无爆音" });
  if (peakDb < -25)
    findings.push({ timeSec: 0, label: "整体音量偏低，复听轻声词" });
  if (Math.abs(info.durationSec - durationSec) > 0.2)
    findings.push({
      timeSec: Math.max(0, durationSec - 1),
      label: "音视频结尾长度不同",
    });
  for (const m of stderr.matchAll(
    /(black_start:|silence_start:)\s*([\d.]+)/g,
  )) {
    const timeSec = Number(m[2]);
    if (Number.isFinite(timeSec) && timeSec < durationSec)
      findings.push({
        timeSec,
        label: m[1].startsWith("black") ? "检测到黑场" : "检测到较长静音",
      });
  }
  return {
    durationSec,
    width: info.width,
    height: info.height,
    fps: info.fps,
    peakDb,
    findings: findings.sort((a, b) => a.timeSec - b.timeSec).slice(0, 80),
  };
}
