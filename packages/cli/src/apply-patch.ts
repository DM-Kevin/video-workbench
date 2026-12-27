import { realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { videoBrollIssues } from "../../../apps/server/src/qa/rules-validator";
import { allowedPatchModes } from "../../../apps/server/src/tasks/task-pack";
import {
  TimelinePatchSchema,
  TimelineProjectSchema,
  type TimelineProject,
} from "@workbench/schema";
import {
  assertAsciiPath,
  read,
  save,
  timelineRevision,
  TimelineConflict,
} from "../../../apps/server/src/store/project-store";
// 老式独立补丁仍可使用。工作台生成的 task_*.patch.json 必须与同目录任务配对，
// 不能拿 A 项目的批注应用到 B 项目恰好同名的镜头，也不能漏掉任务包后按普通补丁提交。
function checkTask(
  d: string,
  path: string,
  p: ReturnType<typeof TimelinePatchSchema.parse>,
  t: TimelineProject,
  revision: string,
) {
  const file = realpathSync(path);
  const reserved = /^task_.+\.patch\.json$/;
  if (!reserved.test(basename(file)) && !reserved.test(basename(path))) return;
  if (basename(path) !== basename(file))
    throw Error("任务补丁禁止使用指向其他文件名的软链接");
  const task = read(file.replace(/\.patch\.json$/, ".json"));
  if (
    dirname(file) !== realpathSync(d + "/requests") ||
    realpathSync(task.projectDir) !== realpathSync(d) ||
    realpathSync(task.patchPath) !== file
  )
    throw Error("任务与项目或补丁路径不符");
  if (task.kind === "visual_qa") throw Error("视觉复核只读，请返回复核意见");
  // 旧版任务使用序号加时间戳，没有签发时版本。只对这个历史格式保留兼容。
  const legacy =
    task.taskVersion === undefined &&
    /^task_\d+_\d+\.patch\.json$/.test(basename(file));
  if (!legacy && (task.taskVersion !== 2 || task.baseRevision !== revision))
    throw new TimelineConflict("任务版本已过期或不受支持，请重新生成任务");
  if (!allowedPatchModes(task.kind, t, task.sceneId).includes(p.mode))
    throw Error("此任务不允许该补丁类型");
  if (p.mode === "update_scene_props" && p.sceneId !== task.sceneId)
    throw Error("批注只能修改选中镜头");
  if (p.mode === "upsert_scenes") {
    const old = t.scenes.find((s) => s.id === task.sceneId);
    const [scene] = p.scenes;
    if (old?.kind === "video_broll") {
      if (p.scenes.length !== 1 || scene.kind !== "video_broll")
        throw Error("视频批注只能替换选中的一条视频插片");
      // 只排除允许编辑的三个字段，再比较其余内容。以后扩展镜头字段时也不会意外放宽权限。
      const fixed = ({
        videoPath,
        trimStartSec,
        overlayCaption,
        ...rest
      }: typeof old) => rest;
      if (!isDeepStrictEqual(fixed(old), fixed(scene)))
        throw Error("视频批注必须保留镜头编号、起止帧及原有词锚点");
      // 老项目其他镜头可能仍在等待素材。局部返修仅检查这一镜的路径、视频轨和剩余时长。
      const [issue] = videoBrollIssues({ ...t, scenes: [scene] }, d);
      if (issue) throw Error(issue.code + " " + issue.message);
    } else if (
      old?.kind !== "aroll_camera" ||
      p.scenes.length !== 1 ||
      scene.id !== old.id ||
      scene.startFrame !== old.startFrame ||
      scene.endFrame !== old.endFrame ||
      scene.kind === "video_broll"
    )
      throw Error("批注转换只能替换选中的口播镜头并保留原帧区间");
  }
  if (p.mode === "attach_images") {
    for (const img of p.images) {
      const old = t.scenes.find((s) => s.id === img.sceneId);
      if (
        old?.kind !== "motion_broll" ||
        old.imageAsset?.status !== "prompt_draft" ||
        img.imageAsset.status !== "ready" ||
        !img.imageAsset.assetPath
      )
        throw Error("配图任务只能为待生成的提示词绑定已就绪的素材");
    }
  }
  if (p.mode === "replace_full") {
    if (!isDeepStrictEqual(p.timeline.source, t.source))
      throw Error("分镜任务不得替换原片与粗剪");
    if (
      p.timeline.factsToVerify.some(
        (f) =>
          f.verified &&
          !t.factsToVerify.some((prev) => isDeepStrictEqual(prev, f)),
      )
    )
      throw Error("新增或修改的事实必须由用户核验");
  }
}

export async function applyTimelinePatchFile(d: string, path: string) {
  assertAsciiPath(d);
  const p = TimelinePatchSchema.parse(read(path));
  const t = TimelineProjectSchema.parse(read(d + "/timeline.json"));
  const revision = timelineRevision(t);
  checkTask(d, path, p, t, revision);
  const target = (id: string) => {
    const s = t.scenes.find((x) => x.id === id);
    if (!s) throw Error("目标镜头不存在");
    return s;
  };
  switch (p.mode) {
    case "replace_full":
      return save(d, p.timeline, "agent", revision);
    case "upsert_scenes":
      for (const s of p.scenes) {
        const i = t.scenes.findIndex((x) => x.id === s.id);
        if (i < 0) t.scenes.push(s);
        else t.scenes[i] = s;
      }
      break;
    case "update_scene_props": {
      const s = target(p.sceneId);
      if (!("props" in s)) throw Error("先转换为动效镜头");
      s.layout = { ...s.layout, ...p.layout };
      s.props = { ...s.props, ...p.props };
      if (
        s.kind === "motion_broll" &&
        s.templateId === "screenshot_spotlight" &&
        typeof p.props?.imagePath === "string"
      )
        s.imageAsset = p.props.imagePath
          ? { status: "uploaded", assetPath: p.props.imagePath }
          : undefined;
      break;
    }
    case "attach_images":
      for (const img of p.images) {
        const s = target(img.sceneId);
        if (s.kind !== "motion_broll") throw Error("配图需要动效镜头");
        s.imageAsset = img.imageAsset;
        if (s.templateId === "screenshot_spotlight")
          s.props.imagePath = img.imageAsset.assetPath ?? "";
      }
  }
  return save(d, t, "agent", revision);
}
