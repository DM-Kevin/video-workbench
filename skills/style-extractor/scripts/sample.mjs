/**
 * 当 Agent 没有直接的看片工具时，用 FFmpeg 在本机取样。只处理用户提供的本地视频文件。
 * 输出时间均相对原片开头，照片是指定时刻附近的画面，精确切点仍要用播放器核实。
 */
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { lstatSync, mkdtempSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: "string" },
    to: { type: "string" },
    count: { type: "string" },
    audio: { type: "boolean" },
  },
});
const input = resolve(positionals[0] || ".");
if (positionals.length !== 1 || !lstatSync(input).isFile())
  throw Error("请输入一个用户指定的本地视频文件，不能传网页地址");
const media = [
  "-v",
  "error",
  "-protocol_whitelist",
  "file",
  "-format_whitelist",
  "mov,matroska,webm,avi,flv,mpegts,mpeg,asf",
];
const info = JSON.parse(
  execFileSync(
    "ffprobe",
    [
      ...media,
      "-show_entries",
      "format=duration:stream=codec_type,width,height",
      "-of",
      "json",
      input,
    ],
    { encoding: "utf8" },
  ),
);
const duration = Number(info.format.duration);
if (
  !Number.isFinite(duration) ||
  duration <= 0 ||
  !info.streams.some((s) => s.codec_type === "video")
)
  throw Error("视频时长或视频轨不可用");
const from = Number(values.from ?? 0),
  to = Number(values.to ?? duration),
  count = Number(values.count ?? 10);
if (!(
  from >= 0 &&
  to > from &&
  to <= duration + 0.001 &&
  Number.isInteger(count) &&
  count >= 1 &&
  count <= 24
))
  throw Error("请核对时间窗和采样张数（1 至 24）");
if (values.audio && to - from > 30)
  throw Error("核听时请选不超过 30 秒的时间窗，长片先采画面");
const dir = mkdtempSync(join(tmpdir(), "style-samples-"));
const run = (sec, ...params) =>
  execFileSync(
    "ffmpeg",
    ["-nostdin", ...media, "-ss", String(sec), "-i", input, ...params],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
const frames = [];
for (let i = 0; i < count; i++) {
  const at = Number((from + ((to - from) * (i + 0.5)) / count).toFixed(4));
  const file = join(dir, "frame-" + String(i + 1).padStart(2, "0") + ".jpg");
  run(
    at,
    "-map",
    "0:v:0",
    "-frames:v",
    "1",
    "-vf",
    "scale='min(iw,1000)':-2",
    "-q:v",
    "3",
    file,
  );
  if (!lstatSync(file).size) throw Error("抽帧失败，请调整时间窗");
  frames.push({ at, file });
}
const hasAudio = info.streams.some((s) => s.codec_type === "audio");
const sample = { duration, hasAudio, from, to, frames, dir };
if (hasAudio && values.audio) {
  sample.audio = join(dir, "check.wav");
  run(
    from,
    "-map",
    "0:a:0",
    "-t",
    String(to - from),
    "-ac",
    "1",
    "-ar",
    "24000",
    sample.audio,
  );
}
writeFileSync(join(dir, "samples.json"), JSON.stringify(sample, null, 2));
console.log(JSON.stringify(sample, null, 2));
