import { renderMedia, selectComposition } from "@remotion/renderer";
import { renderEnvironment } from "../src/render/renderer";
import { resolve } from "node:path";
import { existsSync } from "node:fs";

// 单独输出无声解释动画，让两份分镜使用完全相同的实验条件，避免复制进用户项目。
const outputLocation = resolve(process.argv[2] || "projects/shift.mp4");
if (existsSync(outputLocation)) throw Error("请指定新的输出位置");
const env = await renderEnvironment();
const composition = await selectComposition({ ...env, id: "TimeShiftExample" });
await renderMedia({
  ...env,
  composition,
  outputLocation,
  codec: "h264",
  crf: 16,
  concurrency: 4,
  muted: true,
  isProduction: false,
});
console.log(outputLocation);
