import { spawn } from "node:child_process";

// 按原片时间等宽分桶，波形和词表共用原片坐标。只保留每个桶的峰值，长视频也无需把整条音频放进内存。
export async function audioPeaks(path: string, seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return [];
  const rate = 8000;
  const peaks = new Uint8Array(Math.min(4800, Math.ceil(seconds * rate)));
  const step = (seconds * rate) / peaks.length;
  const child = spawn(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-i",
      path,
      "-vn",
      "-ac",
      "1",
      "-ar",
      String(rate),
      "-af",
      "aresample=async=1:first_pts=0",
      "-f",
      "s8",
      "pipe:1",
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  let sample = 0;
  await new Promise<void>((resolve, reject) => {
    child.stdout.on("data", (chunk: Buffer) => {
      for (const value of chunk) {
        const bin = Math.floor(sample++ / step);
        if (bin >= peaks.length) break;
        const amplitude = value > 127 ? 256 - value : value;
        if (amplitude > peaks[bin]) peaks[bin] = amplitude;
      }
    });
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(Error("无法读取原片波形")),
    );
  });
  // 开方压缩使较轻的气口也能看清，同时保持真正的静音为零。
  const max = Math.max(1, ...peaks);
  return Array.from(peaks, (n) => Math.round(Math.sqrt(n / max) * 100) / 100);
}
