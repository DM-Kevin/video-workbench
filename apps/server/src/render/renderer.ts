import { bundle } from "@remotion/bundler";
import {
  renderMedia,
  selectComposition,
  renderStill,
} from "@remotion/renderer";
import {
  realpathSync,
  rmSync,
  existsSync,
  mkdirSync,
  cpSync,
  constants,
  mkdtempSync,
} from "node:fs";
import { resolve, basename } from "node:path";
import { TimelineProjectSchema, type TimelineProject } from "@workbench/schema";
import { videoBrollIssues } from "../qa/rules-validator";
import { assertAsciiPath } from "../store/project-store";
import { ff, probeVideo, probeVideoStartTime } from "../media/ffmpeg";
export const root = resolve(import.meta.dirname, "../../../..");
export const audioRoot = root + "/assets/audio";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const renderConcurrency = Number(process.env.WORKBENCH_CONCURRENCY || 4);
const glBackend = process.env.WORKBENCH_GL as
  | "angle"
  | "egl"
  | "swiftshader"
  | "swangle"
  | "vulkan"
  | "angle-egl"
  | undefined;
let cache: Promise<string> | undefined;
export type RenderProgress = { progress: number };
export function check(t: TimelineProject, d: string) {
  for (const p of [
    root,
    d,
    t.source.cutVideoPath,
    t.source.previewProxyPath,
    t.source.rawVideoPath,
  ])
    assertAsciiPath(p);
  TimelineProjectSchema.parse(t);
  // 抽帧和样片允许跳过完整成片质检，但不能把不存在、越界或时长不足的视频交给解码器。
  const [issue] = videoBrollIssues(t, d);
  if (issue)
    throw Error(issue.code + " · " + issue.sceneId + " · " + issue.message);
  // 即使文件还未生成也验证最近的真实父目录，拒绝相对路径穿越和软链接逃逸。
  function inside(base: string, path: string) {
    assertAsciiPath(path);
    const target = resolve(base, path);
    if (!target.startsWith(resolve(base) + "/"))
      throw Error("素材路径超出工程");
    let parent = target;
    while (!existsSync(parent)) parent = resolve(parent, "..");
    if (
      existsSync(base) &&
      !(realpathSync(parent) + "/").startsWith(realpathSync(base) + "/")
    )
      throw Error("素材实际位置超出工程");
  }
  for (const p of [
    t.source.rawVideoPath,
    t.source.cutVideoPath,
    t.source.previewProxyPath,
  ])
    inside(d, p);
  const b = t.audio.bgm;
  if (b) inside(b.sourceType === "bundled_cc0" ? audioRoot : d, b.assetPath);
  for (const s of t.scenes) {
    if (s.kind === "motion_broll" && s.imageAsset?.assetPath)
      inside(d, s.imageAsset.assetPath);
    if ("props" in s && s.props.imagePath) inside(d, String(s.props.imagePath));
  }
}
// 两种成片共用已安装的渲染环境，教学片无需复制口播媒体。
export async function renderEnvironment() {
  assertAsciiPath(root);
  mkdirSync(root + "/projects", { recursive: true });
  const serveUrl = await (cache ??= bundle({
    entryPoint: root + "/packages/remotion/src/index.ts",
    outDir: mkdtempSync(root + "/projects/bundle-"),
    rootDir: root,
  }).catch((e) => {
    cache = undefined;
    throw e;
  }));
  return {
    serveUrl,
    browserExecutable: existsSync(chrome) ? chrome : undefined,
    chromiumOptions: glBackend ? { gl: glBackend } : undefined,
  };
}
async function prepare(
  t: TimelineProject,
  d: string,
  sample = false,
  id?: string,
) {
  const scene = t.scenes.find((s) => s.id === id);
  if (id && (!scene || !("templateId" in scene))) throw Error("请选择动效镜头");
  const { serveUrl, ...browser } = await renderEnvironment();
  // 每次渲染隔离素材目录，避免多项目同名文件互相覆盖。
  const dir = mkdtempSync(serveUrl + "/media-");
  for (const [p, n] of [
    [d + "/assets", "assets"],
    [audioRoot, "audio"],
    [resolve(d, t.source.cutVideoPath), basename(t.source.cutVideoPath)],
  ])
    cpSync(p, dir + "/" + n, {
      recursive: true,
      mode: constants.COPYFILE_FICLONE,
    });
  const assetBaseUrl = "/" + basename(dir);
  const inputProps = scene
    ? { scene, canvas: t.meta.canvas, assetBaseUrl }
    : { timeline: t, previewMode: sample ? "sample15s" : "full", assetBaseUrl };
  const common = {
    serveUrl,
    inputProps,
    ...browser,
  };
  const composition = await selectComposition({
    ...common,
    id: scene ? "SingleSceneAlpha" : "MainVideo",
  });
  return {
    ...common,
    composition,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
export function stills(
  t: TimelineProject,
  d: string,
  frames: number[],
  outputs: string[],
) {
  check(t, d);
  return prepare(t, d).then(async ({ cleanup, ...opts }) => {
    try {
      for (const [i, frame] of frames.entries())
        await renderStill({
          ...opts,
          frame,
          output: outputs[i],
          imageFormat: "png",
        });
    } finally {
      cleanup();
    }
  });
}
export function renderSingleSceneAlpha(
  t: TimelineProject,
  id: string,
  d: string,
) {
  check(t, d);
  return prepare(t, d, false, id).then(async ({ cleanup, ...opts }) => {
    try {
      const movPath =
        d + "/exports/scene-" + t.scenes.findIndex((s) => s.id === id) + ".mov";
      await renderMedia({
        ...opts,
        outputLocation: movPath,
        codec: "prores",
        proResProfile: "4444",
        pixelFormat: "yuva444p10le",
        imageFormat: "png",
        muted: true,
        concurrency: renderConcurrency,
      });
      return { movPath };
    } finally {
      cleanup();
    }
  });
}
export function renderFinalMp4(
  t: TimelineProject,
  d: string,
  o: {
    sampleOnly?: boolean;
    isolatedSample?: boolean;
    halfScale?: boolean;
    onProgress?: (p: RenderProgress) => void;
  } = {},
) {
  check(t, d);
  return prepare(t, d, o.sampleOnly).then(async ({ cleanup, ...opts }) => {
    try {
      const name = o.halfScale
        ? "preview-half"
        : o.sampleOnly
          ? "sample"
          : "full";
      // 同一底稿可以并行试剪。每份候选使用独立目录，不能覆盖网页正在复核的正式样片。
      const out =
        o.sampleOnly && o.isolatedSample
          ? mkdtempSync(d + "/exports/audition-")
          : d + "/exports";
      const mp4Path = out + "/" + name + ".mp4",
        dry = mp4Path + ".dry.mp4";
      await renderMedia({
        ...opts,
        codec: "h264",
        ...(o.sampleOnly ? { isProduction: false } : {}),
        scale: o.halfScale ? 0.5 : 1,
        outputLocation: dry,
        concurrency: renderConcurrency,
        onProgress: (p) => o.onProgress?.({ progress: p.progress * 0.94 }),
      });
      // 探测干声母版视频流起始 PTS 偏移，混音时按视频真实起播时间对齐防止 1~2 帧微错位。
      const videoOffsetSec = await probeVideoStartTime(dry);
      const b = t.audio.bgm,
        inputs = ["-i", dry];
      let graph = "[0:a]";
      if (b) {
        const music = resolve(
          b.sourceType === "bundled_cc0" ? audioRoot : d,
          b.assetPath,
        );
        assertAsciiPath(music);
        if (videoOffsetSec > 0.001) {
          inputs.push("-itsoffset", String(videoOffsetSec));
        }
        inputs.push("-stream_loop", "-1", "-i", music);
        // 保留闪避目标音量的底层，其余电平随人声压缩，混音长度以干声为准。
        const floor = 10 ** (b.duckedVolumeDb / 20),
          extra = Math.max(0, 10 ** (b.baseVolumeDb / 20) - floor);
        graph =
          "[0:a]asplit[voice][key];[1:a]asplit[low][high];[low]volume=" +
          floor +
          "[bed];[high]volume=" +
          extra +
          "[dyn];[dyn][key]sidechaincompress=threshold=0.006:ratio=15:attack=10:release=280[duck];[voice][bed][duck]amix=inputs=3:duration=first:normalize=0,";
      }
      await ff(
        ...inputs,
        "-filter_complex",
        graph + "loudnorm=I=-14:TP=-1.5:LRA=11[mix]",
        "-map",
        "0:v",
        "-map",
        "[mix]",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        // 响度滤镜和 AAC 的尾部补齐可能超过最后一帧，封装时以合成帧数为准。
        "-t",
        String(opts.composition.durationInFrames / opts.composition.fps),
        "-movflags",
        "+faststart",
        mp4Path,
      );
      o.onProgress?.({ progress: 1 });
      return { mp4Path, durationSec: (await probeVideo(mp4Path)).durationSec };
    } finally {
      cleanup();
    }
  });
}
