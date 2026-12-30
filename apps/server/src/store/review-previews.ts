import { randomUUID } from "node:crypto";
import { lstatSync, readdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  PreviewToken,
  type ReviewPreview,
  type ReviewStage,
} from "@workbench/schema";
import { run } from "../media/ffmpeg";
import { reviewDigest } from "../qa/review-check";
import { videoDurationSec } from "../qa/rules-validator";

// CLI 和审片服务共用本机项目目录。仅接收本期的一次性暂存编号，不从 HTTP 参数访问任意工程路径。
// 文件名限定用途，文件顺序就是导演给的顺序。临时目录与正式目录同卷，交片时整体改名。
export async function preparePreviews(
  d: string,
  stage: ReviewStage,
  token: unknown,
) {
  if (token === undefined) return;
  const from = join(d, "reviews", PreviewToken.parse(token));
  if (!lstatSync(from).isDirectory()) throw Error("无效的预览目录");
  const files = readdirSync(from).sort();
  if (!files.length || files.length > 8 || stage === "full")
    throw Error("请仅随粗剪或样片附上预览");
  const folder = "reviews/preview-" + randomUUID();
  const items: ReviewPreview[] = [];
  for (const name of files) {
    const kind =
      name === "cover.jpg"
        ? "cover"
        : name === "opening.mp4"
          ? "opening"
          : /^frame-[1-6]\.jpg$/.test(name)
            ? "frame"
            : undefined;
    if (!kind || (kind === "opening" && stage !== "sample"))
      throw Error("附件类型或阶段不正确");
    const src = join(from, name);
    const info = lstatSync(src);
    if (!info.isFile() || info.nlink !== 1 || !info.size)
      throw Error("预览文件缺失或路径无效");
    if (kind === "opening") videoDurationSec(src);
    // 限定容器并实际解码一帧。片头是独立预演，可以无声，不参与主片的时长与音轨体检。
    await run(
      "ffmpeg",
      [
        "-v",
        "error",
        "-xerror",
        "-nostdin",
        "-protocol_whitelist",
        "file",
        "-f",
        kind === "opening" ? "mov" : "mjpeg",
        "-i",
        src,
        "-map",
        "0:V:0",
        "-frames:v",
        "1",
        "-f",
        "null",
        "-",
      ],
      { timeout: 15000 },
    );
    items.push({
      kind,
      path: folder + "/" + name,
      digest: await reviewDigest(src),
    });
  }
  return {
    items,
    move: () => renameSync(from, join(d, folder)),
    undo: () => renameSync(join(d, folder), from),
  };
}

// 用户通过的是这一稿展示的附件。只检查当前版本，不用新稿覆盖已归档的旧方案图。
export async function verifyPreviews(d: string, items: ReviewPreview[] = []) {
  for (const item of items) {
    if (
      !/^reviews\/preview-[0-9a-f-]{36}\/(cover\.jpg|opening\.mp4|frame-[1-6]\.jpg)$/.test(
        item.path,
      )
    )
      throw Error("无效的预览路径");
    const file = join(d, item.path);
    if (
      !lstatSync(dirname(file)).isDirectory() ||
      !lstatSync(file).isFile() ||
      (await reviewDigest(file)) !== item.digest
    )
      throw Error("本版预览已变化，请退回重新交片");
  }
}
