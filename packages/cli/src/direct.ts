import { basename, dirname, resolve } from "node:path";
import { realpathSync, writeFileSync, mkdtempSync } from "node:fs";
import {
  compileDirectorPlan,
  DirectorPlanSchema,
  TimelineProjectSchema,
} from "@workbench/schema";
import {
  assertAsciiPath,
  read,
  timelineRevision,
} from "../../../apps/server/src/store/project-store";
import { runHardRulesQa } from "../../../apps/server/src/qa/rules-validator";
import { applyTimelinePatchFile } from "./apply-patch";

// 仅接收工作台签发的分镜任务。写回路径从任务文件位置推导，不使用 JSON 指向的任意路径。
export async function direct(
  taskPath: string,
  planPath: string,
  action: boolean | "sample" | "frames" = false,
) {
  const file = resolve(taskPath),
    requests = dirname(file),
    d = dirname(requests);
  assertAsciiPath(d);
  const task = read(file);
  const patchPath = file.replace(/\.json$/, ".patch.json");
  if (
    !/^task_[a-f0-9-]+\.json$/.test(basename(file)) ||
    basename(requests) !== "requests" ||
    realpathSync(requests) !== realpathSync(d) + "/requests" ||
    realpathSync(file) !== realpathSync(requests) + "/" + basename(file) ||
    task.projectDir !== d ||
    task.patchPath !== patchPath ||
    task.kind !== "plan_storyboard" ||
    task.taskVersion !== 2
  )
    throw Error("仅接受原项目内的 v2 分镜任务");
  const current = TimelineProjectSchema.parse(read(d + "/timeline.json"));
  if (timelineRevision(current) !== task.baseRevision)
    throw Error("任务版本已过期，请重新生成任务");
  const plan = DirectorPlanSchema.parse(read(planPath));
  const timeline = compileDirectorPlan(current, plan);
  const qa = runHardRulesQa(timeline, d);
  const blocking = qa.errors.filter((e) => e.code !== "UNVERIFIED_FACTS");
  if (blocking.length) throw Error(JSON.stringify(blocking, null, 2));
  const result = {
    shots: timeline.scenes.map(({ id, startFrame, endFrame, kind }, i) => ({
      id,
      kind,
      startFrame,
      endFrame,
      intent: plan.beats[i].intent,
    })),
    audio: timeline.audio.sfxCues,
    review: timeline.factsToVerify,
    qa,
  };
  if (!action) return { ...result, applied: false };
  // 不必渲染整片就能看见各镜头指定的构图。每镜可以挑一个动作帧，默认取中间帧。
  if (action === "frames") {
    const { stills } = await import("../../../apps/server/src/render/renderer");
    const out = mkdtempSync(d + "/exports/frames-");
    const frames = timeline.scenes.map(
      (s, i) =>
        s.startFrame +
        (plan.beats[i].previewAt ??
          Math.floor((s.endFrame - s.startFrame) / 2)),
    );
    const images = frames.map((n) => out + "/frame-" + n + ".png");
    await stills(timeline, d, frames, images);
    writeFileSync(out + "/beats.json", JSON.stringify(plan, null, 2), {
      flag: "wx",
    });
    const latest = TimelineProjectSchema.parse(read(d + "/timeline.json"));
    return {
      ...result,
      frames,
      images,
      applied: false,
      stale: timelineRevision(latest) !== task.baseRevision,
    };
  }
  if (action === "sample") {
    const { renderFinalMp4 } =
      await import("../../../apps/server/src/render/renderer");
    const sample = await renderFinalMp4(timeline, d, {
      sampleOnly: true,
      isolatedSample: true,
    });
    // 固化试剪时真正使用的分镜，避免修改草稿后把另一版误当成已审阅方案。
    const candidate = dirname(sample.mp4Path) + "/beats.json";
    writeFileSync(candidate, JSON.stringify(plan, null, 2), { flag: "wx" });
    const latest = TimelineProjectSchema.parse(read(d + "/timeline.json"));
    return {
      ...result,
      ...sample,
      candidate,
      applied: false,
      baseRevision: task.baseRevision,
      stale: timelineRevision(latest) !== task.baseRevision,
    };
  }
  // 禁止覆盖另一个 Agent 留在同一任务下的补丁。实际保存时还会再次比对时间线版本并写入快照。
  writeFileSync(
    patchPath,
    JSON.stringify({ mode: "replace_full", timeline }, null, 2),
    { flag: "wx" },
  );
  const saved = await applyTimelinePatchFile(d, patchPath);
  return { ...result, applied: true, ...saved };
}
