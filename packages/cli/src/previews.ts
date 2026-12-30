import {
  copyFileSync,
  lstatSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { run } from "../../../apps/server/src/media/ffmpeg";
import type { ReviewStage } from "@workbench/schema";

export type PreviewInput = {
  frame?: string[];
  cover?: string;
  opening?: string;
};

// 预览只是送审副本，不重写导演工程，也不作为下一次剪辑的输入素材。图片统一解码成 JPEG，
// 不把原文件名、EXIF、外部路径或网页代码发给浏览器。片头保留原声和画幅，单独播放。
export async function withPreviews<T>(
  dir: string,
  stage: ReviewStage,
  input: PreviewInput,
  send: (token?: string) => Promise<T>,
) {
  const { frame = [], cover, opening } = input;
  if (!frame.length && cover === undefined && opening === undefined)
    return send();
  if (
    frame.length > 6 ||
    stage === "full" ||
    (opening !== undefined && stage !== "sample")
  )
    throw Error("粗剪或样片可附封面与最多六张关键帧，片头短片仅随样片提交");
  const parent = join(dir, "reviews");
  if (!lstatSync(parent).isDirectory() || !lstatSync(dir).isDirectory())
    throw Error("审片目录无效");
  const temp = mkdtempSync(join(parent, "draft-"));
  function source(path: string) {
    const file = realpathSync(resolve(path));
    if (!statSync(file).isFile()) throw Error("请提供预览文件");
    return file;
  }
  try {
    const stills = frame.map((path, i) => ({
      path,
      name: "frame-" + (i + 1) + ".jpg",
    }));
    if (cover !== undefined) stills.push({ path: cover, name: "cover.jpg" });
    for (const { path, name } of stills) {
      const file = source(path);
      if (!/\.(png|jpe?g|webp)$/i.test(file))
        throw Error("预览图请用 PNG、JPEG 或 WebP");
      await run(
        "ffmpeg",
        [
          "-v",
          "error",
          "-nostdin",
          "-xerror",
          "-protocol_whitelist",
          "file",
          "-f",
          "image2",
          "-pattern_type",
          "none",
          "-i",
          file,
          "-frames:v",
          "1",
          "-map_metadata",
          "-1",
          "-vf",
          "scale=w='min(iw,1600)':h='min(ih,1600)':force_original_aspect_ratio=decrease",
          "-q:v",
          "2",
          "-update",
          "1",
          join(temp, name),
        ],
        { timeout: 20000 },
      );
    }
    if (opening !== undefined)
      copyFileSync(source(opening), join(temp, "opening.mp4"));
    return await send(basename(temp));
  } finally {
    // 提交成功后服务端已整体移走本次目录，失败则只清理本进程创建的暂存副本。
    rmSync(temp, { recursive: true, force: true });
  }
}
