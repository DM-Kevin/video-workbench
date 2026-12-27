import { spawn } from "node:child_process";
import { basename } from "node:path";
import { probeVideo } from "../media/ffmpeg";

export interface PacePassage {
  startSec: number;
  endSec: number;
  meanArea: number;
  peakArea: number;
}

export interface PaceReport {
  file: string;
  durationSec: number;
  stillRatio: number;
  medianArea: number;
  quietRuns: PacePassage[];
  weakestPassages: PacePassage[];
  strongestPassage: PacePassage | null;
}

/**
 * 借鉴 Cinetic tempo.py / frames.mjs check 的像素级真实节奏分析器：
 * 通过 FFmpeg 将已渲染视频按 10fps 解码为 192px 高的轻量 RGB 帧流，
 * 比较相隔 200ms 的像素变化率（忽略 <= 16 的编码噪点），自动定位死静段与最拖沓的 3 个弱节奏窗口。
 */
export async function analyzeRenderedPace(
  videoPath: string,
  options: { tailSec?: number; windowSec?: number } = {},
): Promise<PaceReport> {
  const info = await probeVideo(videoPath);
  const tailSec = Math.min(options.tailSec ?? 1.2, Math.max(0, info.durationSec - 0.5));
  const windowSec = options.windowSec ?? 1.4;
  // 按短边缩放，保证横向/竖向视频解码开销恒定在毫秒级
  const scaleH = 192;
  const scaleW = Math.max(2, Math.round((info.width / info.height) * scaleH) & ~1);
  const frameBytes = scaleW * scaleH * 3;

  const raw = await new Promise<Buffer>((resolveBuf, reject) => {
    const chunks: Buffer[] = [];
    const child = spawn(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        videoPath,
        "-vf",
        `fps=10,scale=${scaleW}:${scaleH}`,
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let errText = "";
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.stderr.on("data", (d: Buffer) => (errText += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(errText || `ffmpeg 退出码 ${code}`));
      else resolveBuf(Buffer.concat(chunks));
    });
  });

  const frameCount = Math.floor(raw.length / frameBytes);
  const samples: Array<{ t: number; area: number; center: number }> = [];
  const y0 = Math.floor(scaleH / 4);
  const y1 = scaleH - y0;
  const x0 = Math.floor(scaleW / 4);
  const x1 = scaleW - x0;
  const totalPixels = scaleW * scaleH;
  const centerPixels = Math.max(1, (y1 - y0) * (x1 - x0));

  // 每隔 2 帧（200ms）比较一次像素变化，避开微小编码颗粒噪点
  for (let i = 2; i < frameCount; i++) {
    const t = Number((i / 10).toFixed(1));
    if (t >= info.durationSec - tailSec - 1e-6) break;
    const baseA = (i - 2) * frameBytes;
    const baseB = i * frameBytes;
    let changedAll = 0;
    let changedCenter = 0;
    for (let y = 0; y < scaleH; y++) {
      const inY = y >= y0 && y < y1;
      for (let x = 0; x < scaleW; x++) {
        const off = (y * scaleW + x) * 3;
        const dr = Math.abs(raw[baseB + off] - raw[baseA + off]);
        const dg = Math.abs(raw[baseB + off + 1] - raw[baseA + off + 1]);
        const db = Math.abs(raw[baseB + off + 2] - raw[baseA + off + 2]);
        if (Math.max(dr, dg, db) > 16) {
          changedAll++;
          if (inY && x >= x0 && x < x1) changedCenter++;
        }
      }
    }
    samples.push({
      t,
      area: Number((changedAll / totalPixels).toFixed(5)),
      center: Number((changedCenter / centerPixels).toFixed(5)),
    });
  }

  if (!samples.length) {
    return {
      file: basename(videoPath),
      durationSec: info.durationSec,
      stillRatio: 0,
      medianArea: 0,
      quietRuns: [],
      weakestPassages: [],
      strongestPassage: null,
    };
  }

  const quietFlags = samples.map((s) => s.area < 0.035 && s.center < 0.085);
  // 平滑单帧偶发波动，避免一帧微颤打断连续静止区间检测
  for (let i = 1; i < quietFlags.length - 1; i++) {
    if (!quietFlags[i] && quietFlags[i - 1] && quietFlags[i + 1] && samples[i].area < 0.065) {
      quietFlags[i] = true;
    }
  }

  const toPassage = (lo: number, hi: number): PacePassage => {
    const slice = samples.slice(lo, hi);
    const meanArea = slice.reduce((acc, x) => acc + x.area, 0) / slice.length;
    const peakArea = Math.max(...slice.map((x) => x.area));
    return {
      startSec: Number(Math.max(0, slice[0].t - 0.2).toFixed(1)),
      endSec: slice[slice.length - 1].t,
      meanArea: Number(meanArea.toFixed(5)),
      peakArea: Number(peakArea.toFixed(5)),
    };
  };

  // 连续 >= 9 个采样点（约 1.0 秒以上）判定为持续静止/弱节奏段
  const quietRuns: PacePassage[] = [];
  let runStart = -1;
  for (let i = 0; i <= quietFlags.length; i++) {
    if (i < quietFlags.length && quietFlags[i]) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      if (i - runStart >= 9) quietRuns.push(toPassage(runStart, i));
      runStart = -1;
    }
  }
  quietRuns.sort((a, b) => b.endSec - b.startSec - (a.endSec - a.startSec));

  // 滑动窗口计算综合动态分数，挑选非重叠的 3 个最弱窗口与 1 个最强窗口
  const winLen = Math.min(samples.length, Math.max(1, Math.round(windowSec * 10) - 1));
  const scores: Array<{ idx: number; score: number }> = [];
  for (let i = 0; i <= samples.length - winLen; i++) {
    let sum = 0;
    for (let j = i; j < i + winLen; j++) {
      sum += 0.72 * samples[j].area + 0.28 * samples[j].center;
    }
    scores.push({ idx: i, score: sum / winLen });
  }
  const byWeak = [...scores].sort((a, b) => a.score - b.score || a.idx - b.idx);
  const picked: number[] = [];
  for (const item of byWeak) {
    if (picked.every((p) => Math.abs(p - item.idx) >= winLen + 1)) {
      picked.push(item.idx);
      if (picked.length === 3) break;
    }
  }
  const best = scores.reduce((a, b) => (b.score > a.score ? b : a), scores[0]);
  const sortedAreas = samples.map((s) => s.area).sort((a, b) => a - b);
  const medianArea = sortedAreas[Math.floor(sortedAreas.length / 2)];
  const stillRatio = Number(
    (quietFlags.filter(Boolean).length / quietFlags.length).toFixed(4),
  );

  return {
    file: basename(videoPath),
    durationSec: Number(info.durationSec.toFixed(2)),
    stillRatio,
    medianArea,
    quietRuns,
    weakestPassages: picked.map((i) => toPassage(i, i + winLen)),
    strongestPassage: best ? toPassage(best.idx, best.idx + winLen) : null,
  };
}
