import {
  AgentTaskRequestSchema,
  DEFAULT_LAYOUT,
  TEMPLATE_DICTIONARY,
  type TimelineProject,
  duration,
} from "@workbench/schema";
import { randomUUID } from "node:crypto";
import { currentEvidence } from "../qa/evidence";
import {
  ProjectStore,
  write,
  assertAsciiPath,
  timelineRevision,
  TimelineConflict,
} from "../store/project-store";
import { dirname, basename, resolve } from "node:path";
import { readdirSync } from "node:fs";
import { createAnnotatedFrame } from "../media/ffmpeg";
export type CreateTaskInput = Parameters<
  typeof AgentTaskRequestSchema.parse
>[0];
// 能力限制由程序和任务包共用。不能仅相信补丁作者自行填写的 allowedPatchModes。
export function allowedPatchModes(
  kind: string,
  t: TimelineProject,
  sceneId?: string,
) {
  switch (kind) {
    case "plan_storyboard":
      return ["replace_full"];
    case "generate_images":
      return ["attach_images"];
    case "apply_annotation": {
      // 口播和视频插片都没有 props。二者提交完整单镜，CLI 再按原镜头类型校验可修改范围。
      const kind = t.scenes.find((s) => s.id === sceneId)?.kind;
      return kind === "aroll_camera" || kind === "video_broll"
        ? ["upsert_scenes"]
        : ["update_scene_props"];
    }
    case "visual_qa":
      return [];
    default:
      throw Error("未知任务类型");
  }
}

// 缺失或旧版证据不输出路径。单镜头确实没有接缝，不应要求凭空生成接缝图。
export function reviewEvidence(d: string, t: TimelineProject) {
  const paths = currentEvidence(d, t);
  const required: (keyof typeof paths)[] = ["contactSheet", "paceReport"];
  if (t.scenes.some((s) => s.startFrame > 0 && s.startFrame < duration(t)))
    required.push("joinsStrip");
  return { ...paths, missingEvidence: required.filter((k) => !paths[k]) };
}

const workbenchRoot = resolve(import.meta.dirname, "../../../..");
const directorGuide = workbenchRoot + "/skills/motion-director/SKILL.md";
const timelineGuide = workbenchRoot + "/skills/workbench-director/SKILL.md";
// 路径允许空格和单引号，生成的命令可直接粘贴到本地 zsh 或 bash。
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";

export async function createAgentTaskPack(
  d: string,
  input: CreateTaskInput,
  still?: string,
  expectedRevision?: string,
) {
  d = resolve(d);
  assertAsciiPath(d);
  const a = AgentTaskRequestSchema.parse(input),
    t = new ProjectStore(dirname(d)).loadTimeline(basename(d));
  const baseRevision = timelineRevision(t);
  // 截图可能耗时数秒，防止把旧图误绑到刚刚写入的新时间线。
  if (expectedRevision !== undefined && expectedRevision !== baseRevision)
    throw new TimelineConflict("生成任务期间时间线已变化，请重新选择镜头");
  const prefix = d + "/requests/task_" + randomUUID();
  const taskPath = prefix + ".json";
  let annotatedPngUrl, allowedTransitions, annotatedPng;
  if (a.kind === "apply_annotation") {
    const s = t.scenes.find(
      (x) =>
        x.id === a.sceneId && x.startFrame <= a.frame! && x.endFrame > a.frame!,
    );
    if (!s || a.frame! >= duration(t)) throw Error("批注帧不属于目标镜头");
    if (s.kind === "aroll_camera")
      allowedTransitions = [
        "keep_aroll",
        "convert_to_pip_overlay",
        "convert_to_motion_broll",
      ];
    else if (s.kind === "video_broll")
      allowedTransitions = ["keep_video_broll"];
    const r = await createAnnotatedFrame(
      still ?? t.source.cutVideoPath,
      still ? 0 : a.frame!,
      30,
      a.box!,
      prefix + "_annotated.png",
    );
    a.box = r.clampedBox;
    annotatedPng = r.pngPath;
    annotatedPngUrl =
      "/api/projects/" + t.projectId + "/media/requests/" + basename(r.pngPath);
  }
  const patchPath = prefix + ".patch.json";
  const readonly = a.kind === "visual_qa";
  const cli = "pnpm -C " + quote(workbenchRoot) + " workbench ";
  const directorPlanPath =
    a.kind === "plan_storyboard" &&
    t.captions.length &&
    t.source.cutSegments.length
      ? prefix + ".beats.json"
      : undefined;
  const direct = directorPlanPath
    ? cli + "direct " + quote(taskPath) + " " + quote(directorPlanPath)
    : undefined;
  const evidence = readonly ? reviewEvidence(d, t) : { missingEvidence: [] };
  const copyPrompt = [
    "处理视频工作台任务：" + taskPath,
    "本次使用内置时间线。导演指南见 " +
      directorGuide +
      "，项目写回约定见 " +
      timelineGuide +
      "。只读本次任务和有关素材。",
    readonly
      ? "仅返回复核意见，缺少的证据标为未检查，禁止写回。"
      : direct
        ? "你担任本片导演，先看 instruction 和素材，自主选择叙事、视觉和节奏。示例仅供了解格式。将分镜 JSON 保存至 directorPlanPath。运行 commands.direct 演练，按需运行 directFrames 看构图、directSample 试剪。只有已授权整片重排时才运行 commands.directApply，随后 validate、qa。不要重复 apply。无法操作文件时仅返回分镜 JSON。"
        : "按任务包的 allowedPatchModes 生成补丁，保存至 patchPath 并执行 commands。若无法写文件或运行命令，仅返回补丁 JSON 和未执行项，禁止直接覆盖时间线。",
  ].join("\n");
  write(taskPath, {
    taskVersion: 2,
    baseRevision,
    workbenchRoot,
    directorGuide,
    timelineGuide,
    audioManifest: workbenchRoot + "/assets/audio/manifest.json",
    defaultLayout: DEFAULT_LAYOUT,
    allowedPatchModes: allowedPatchModes(a.kind, t, a.sceneId),
    directorPlanPath,
    commands: {
      direct,
      directFrames: direct ? direct + " --frames" : undefined,
      directSample: direct ? direct + " --sample" : undefined,
      directApply: direct ? direct + " --apply" : undefined,
      apply: readonly
        ? undefined
        : cli + "apply " + quote(d) + " " + quote(patchPath),
      validate: cli + "validate " + quote(d),
      qa: cli + "qa " + quote(d),
    },
    ...a,
    projectDir: d,
    timeline: d + "/timeline.json",
    transcript: d + "/transcript_cut.json",
    ...evidence,
    assets: readdirSync(d + "/assets"),
    patchPath,
    schema: resolve(import.meta.dirname, "../../../../packages/schema/src"),
    templates: TEMPLATE_DICTIONARY,
    allowedTransitions,
    annotatedPng,
  });
  return {
    taskPath,
    copyPrompt,
    missingEvidence: evidence.missingEvidence,
    annotatedPngUrl,
  };
}
