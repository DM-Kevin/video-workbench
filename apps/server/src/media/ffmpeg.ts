import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import type { CutSegment } from "@workbench/schema";
export const run = promisify(execFile);
export const ff = (...args: string[]) =>
  run("ffmpeg", ["-y", "-loglevel", "error", ...args]);
export async function probeVideo(path: string) {
  const { streams, format } = JSON.parse(
    (
      await run("ffprobe", [
        "-v",
        "error",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        path,
      ])
    ).stdout,
  );
  const { width, height, avg_frame_rate, side_data_list, tags } = streams.find(
    (s: any) => s.codec_type === "video",
  );
  // 手机常把竖屏存成横向像素加旋转矩阵，保持画布和 FFmpeg 自动旋转结果一致。
  const rotated =
    Math.abs(
      Number(
        side_data_list?.find((x: any) => x.rotation != null)?.rotation ??
          tags?.rotate ??
          0,
      ),
    ) %
      180 ===
    90;
  const [a, b] = avg_frame_rate.split("/");
  return {
    width: Number(rotated ? height : width),
    height: Number(rotated ? width : height),
    fps: a / b,
    durationSec: Number(format.duration),
    hasAudio: Boolean(streams.some((s: any) => s.codec_type === "audio")),
  };
}

/**
 * 探测视频流首个 PTS 起始时间偏移（秒）：
 * 原因：H.264 编码器或封装容器的 edit list 可能引入非零起始时间，混音时需对齐该偏移防止音画差 1~2 帧。
 */
export async function probeVideoStartTime(path: string): Promise<number> {
  try {
    const { stdout } = await run("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=start_time",
      "-of",
      "csv=p=0",
      path,
    ]);
    const t = Number(stdout.trim());
    return Number.isFinite(t) && t > 0 ? t : 0;
  } catch {
    return 0;
  }
}
export type Keep = Pick<CutSegment, "id" | "srcStartSec" | "srcEndSec">;
export async function buildCutArollAndProxy(
  raw: string,
  keep: Keep[],
  out: string,
  fps = 30,
) {
  const info = await probeVideo(raw);
  if (!keep.length) throw Error("至少保留一段");
  let durationFrames = 0;
  const filters: string[] = [];
  const mappedSegments = keep.map(({ id, srcStartSec, srcEndSec }, i) => {
    if (!(
      srcStartSec >= 0 &&
      srcEndSec > srcStartSec &&
      srcEndSec <= info.durationSec + 0.05
    ))
      throw Error("剪辑区间越界");
    const outStartFrame = durationFrames,
      count = Math.max(1, Math.round((srcEndSec - srcStartSec) * fps));
    durationFrames += count;
    // 交叉区补足尾部采样，防止多次淡化导致末尾口型漂移。
    filters.push(
      "[0:v]trim=start=" +
        srcStartSec +
        ":end=" +
        srcEndSec +
        ",setpts=PTS-STARTPTS,fps=" +
        fps +
        ",tpad=stop_mode=clone:stop_duration=1,trim=end_frame=" +
        count +
        "[v" +
        i +
        "]",
      (info.hasAudio ? "[0:a]" : "[1:a]") +
        "atrim=start=" +
        srcStartSec +
        ":end=" +
        srcEndSec +
        ",asetpts=PTS-STARTPTS,apad,atrim=duration=" +
        (count / fps + (i < keep.length - 1 ? 0.005 : 0)) +
        "[a" +
        i +
        "]",
    );
    if (i)
      filters.push(
        "[" +
          (i === 1 ? "a0" : "m" + (i - 1)) +
          "][a" +
          i +
          "]acrossfade=d=0.005:c1=tri:c2=tri[m" +
          i +
          "]",
      );
    return {
      id,
      srcStartSec,
      srcEndSec,
      outStartFrame,
      outEndFrame: durationFrames,
    };
  });
  filters.push(
    keep.map((_, i) => "[v" + i + "]").join("") +
      "concat=n=" +
      keep.length +
      ":v=1:a=0[v]",
  );
  const cutVideoPath = join(out, "aroll_cut.mp4"),
    previewProxyPath = join(out, "aroll_proxy.mp4");
  await ff(
    "-i",
    raw,
    ...(info.hasAudio
      ? []
      : ["-f", "lavfi", "-i", "anullsrc=d=" + info.durationSec]),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[v]",
    "-map",
    keep.length === 1 ? "[a0]" : "[m" + (keep.length - 1) + "]",
    "-c:v",
    "libx264",
    "-crf",
    "16",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    cutVideoPath,
  );
  await ff(
    "-i",
    cutVideoPath,
    "-vf",
    "scale=720:-2",
    "-g",
    "15",
    "-keyint_min",
    "15",
    "-preset",
    "veryfast",
    "-movflags",
    "+faststart",
    "-c:a",
    "copy",
    previewProxyPath,
  );
  return { cutVideoPath, previewProxyPath, mappedSegments, durationFrames };
}
export async function createAnnotatedFrame(
  video: string,
  frame: number,
  fps: number,
  box: { x: number; y: number; w: number; h: number },
  pngPath: string,
) {
  const { width, height } = await probeVideo(video);
  function axis(start: number, size: number, limit: number) {
    const first = Math.max(
      0,
      Math.min(limit - 1, Math.floor(Math.min(start, start + size) * limit)),
    );
    return [
      first,
      Math.max(
        1,
        Math.min(limit, Math.ceil(Math.max(start, start + size) * limit)) -
          first,
      ),
    ];
  }
  const [x, w] = axis(box.x, box.w, width),
    [y, h] = axis(box.y, box.h, height);
  await ff(
    "-ss",
    String(frame / fps),
    "-i",
    video,
    "-vf",
    ["drawbox=x=" + x, "y=" + y, "w=" + w, "h=" + h, "color=red", "t=6"].join(
      ":",
    ),
    "-frames:v",
    "1",
    pngPath,
  );
  return {
    pngPath,
    clampedBox: { x: x / width, y: y / height, w: w / width, h: h / height },
  };
}
