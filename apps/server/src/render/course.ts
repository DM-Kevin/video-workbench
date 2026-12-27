import { readFileSync, writeFileSync } from "node:fs";
import {
  renderFrames,
  renderMedia,
  selectComposition,
} from "@remotion/renderer";
import {
  lessonPlan,
  lessonFps,
  type Lesson,
  type Side,
} from "@workbench/schema";
import { audioRoot, renderEnvironment } from "./renderer";
import { ff, run } from "../media/ffmpeg";
import { assertAsciiPath, write } from "../store/project-store";

// 只载入本地四个提示音。嵌进离线预览后，用户无需另外复制素材目录或开放本地文件服务。
export function lessonSounds() {
  return Object.fromEntries(
    ["click", "pop", "chime", "tick"].map((id) => [
      id,
      "data:audio/wav;base64," +
        readFileSync(audioRoot + "/sfx/" + id + ".wav").toString("base64"),
    ]),
  );
}
export function reviewFrames(data: Lesson, side: Side) {
  return lessonPlan(data, side).shots.flatMap((s) => {
    // 每镜一行。最后一次关键动作前、后各一帧，另保留首帧、拖动中、归档中和提取过程。
    const last = s.events.at(-1)!.frame;
    const before =
      s.id === "start"
        ? 0
        : s.id === "archive"
          ? s.events[Math.floor(data.rows.length / 2)].frame
          : s.id === "drag"
            ? s.events[0].frame - 14
            : Math.max(0, last - 6);
    return [before, Math.min(s.frames - 1, last + 17)].map((frame) => ({
      id: s.id,
      frame: s.from + frame,
    }));
  });
}

export async function renderLesson(
  data: Lesson,
  side: Side,
  d: string,
  mode: "frames" | "render" | "test",
) {
  assertAsciiPath(d);
  const plan = lessonPlan(data, side),
    frames = reviewFrames(data, side);
  const opts = {
    ...(await renderEnvironment()),
    inputProps: { data, side, sounds: lessonSounds() },
  };
  const composition = await selectComposition({
    ...opts,
    id: "ComparisonLesson",
  });
  const prefix = d + "/" + side,
    sheet = prefix + "-review.jpg";
  const indices = frames.map((x) => x.frame);
  write(prefix + "-review.json", frames);
  await renderFrames({
    ...opts,
    composition,
    frames: indices,
    outputDir: null,
    imageFormat: "png",
    muted: true,
    concurrency: 3,
    onStart: () => {},
    onFrameUpdate: () => {},
    onFrameBuffer: (image, frame) => {
      writeFileSync(prefix + "-" + indices.indexOf(frame) + ".png", image);
    },
  });
  await ff(
    "-i",
    prefix + "-%d.png",
    "-vf",
    "scale=640:360,tile=2x" + plan.shots.length,
    "-frames:v",
    "1",
    "-q:v",
    "2",
    sheet,
  );
  if (mode === "frames") return { sheet };
  const mp4 = prefix + ".mp4";
  // 回归测试只编码关键点击附近的一秒，正式导出始终覆盖全轨并逐条检查封装规格。
  const hit = plan.shots.find(
    (s) => s.id === (side === "A" ? "copy" : "approve"),
  )!;
  const from = hit.from + hit.events.at(-1)!.frame - 10;
  const test = mode === "test";
  await renderMedia({
    ...opts,
    composition,
    codec: "h264",
    pixelFormat: "yuv420p",
    crf: 16,
    audioCodec: "aac",
    sampleRate: 48000,
    outputLocation: mp4,
    concurrency: Number(process.env.WORKBENCH_CONCURRENCY || 4),
    overwrite: false,
    ...(test
      ? {
          frameRange: [from, from + lessonFps - 1] as [number, number],
          isProduction: false,
        }
      : {}),
  });
  const { streams } = JSON.parse(
    (await run("ffprobe", ["-v", "error", "-show_streams", "-of", "json", mp4]))
      .stdout,
  );
  const video = streams.find(
      (s: { codec_type: string }) => s.codec_type === "video",
    ),
    audio = streams.find(
      (s: { codec_type: string }) => s.codec_type === "audio",
    );
  const n = test ? lessonFps : plan.duration;
  if (
    video?.codec_name !== "h264" ||
    video.width !== 1920 ||
    video.height !== 1080 ||
    Number(video.nb_frames) !== n ||
    video.avg_frame_rate !== "30/1" ||
    audio?.codec_name !== "aac" ||
    audio.sample_rate !== "48000" ||
    !(Math.abs(Number(audio.duration) - n / lessonFps) < 0.06)
  )
    throw Error(side + " 轨时长或音视频规格不符，请复核 " + mp4);
  return { sheet, mp4 };
}
