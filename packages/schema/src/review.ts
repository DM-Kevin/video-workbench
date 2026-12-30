import { planFields, type VisualPlan } from "./visual-plan";
import { Tweak, type FilmSource } from "./layers";
import { z } from "zod";

// 这份协议只描述人和 Agent 怎样交片、验收与返修。不把导演的画面、节奏或技术选型写进时间线。
export const reviewStages = ["rough", "sample", "full"] as const;
export type ReviewStage = (typeof reviewStages)[number];
export const stageNames = { rough: "粗剪", sample: "15 秒样片", full: "全片" };
export const phaseNames = {
  working: "待 Agent 交片",
  review: "待你审片",
  approved: "已终审 · 待导出",
  exported: "已导出",
};
const unit = z.number().finite().min(0).max(1);
const region = z
  .object({ x: unit, y: unit, width: unit.positive(), height: unit.positive() })
  .strict()
  .refine((b) => b.x + b.width <= 1 && b.y + b.height <= 1, "框选范围超出画面");
export type Region = z.infer<typeof region>;
const note = z.object({
  timeSec: z.number().finite().nonnegative(),
  text: z.string().trim().min(1).max(2000),
  box: region.optional(),
  endSec: z.number().finite().positive().optional(),
  targetId: z.string().min(1).max(64).optional(),
});
export type ReviewNote = z.infer<typeof note> & { id: string };
export type ReviewCheck = {
  width: number;
  height: number;
  durationSec: number;
  fps: number;
  peakDb: number | null;
  findings: { timeSec: number; label: string }[];
};
// 审片附件与主片分别计时。只有明确提交的预览才进入本稿，旧项目无需迁移。
// path 是项目内由服务端分配的相对路径，对应已冻结的文件，不能用外部工程路径替代。
export type ReviewPreview = {
  kind: "frame" | "cover" | "opening";
  path: string;
  digest: string;
};
export type ReviewVersion = {
  film?: FilmSource;
  manual?: string;
  superseded?: boolean;
  previews?: ReviewPreview[];
  id: string;
  stage: ReviewStage;
  number: number;
  submittedAt: number;
  summary: string;
  sourceDir: string;
  digest: string;
  check: ReviewCheck;
  notes: ReviewNote[];
  // 仅粗剪保存方案。旧项目不补写从未向用户展示过的风格。
  visualPlan?: VisualPlan;
  // 粗剪的方案或样片的附加预览共用一条非时间码意见，只有粗剪能走单改方案分支。
  designNote?: string;
  earlierDesigns?: {
    plan?: VisualPlan;
    previews?: ReviewPreview[];
    feedback: string;
    changedAt: number;
  }[];
  decision?: "revise" | "pass";
  decidedAt?: number;
};
export type ReviewState = {
  projectId: string;
  title: string;
  brief: string;
  stage: ReviewStage;
  phase: keyof typeof phaseNames;
  revision: number;
  updatedAt: number;
  versions: ReviewVersion[];
  exportedFile?: string;
  // 制作进度只供旁观，不消耗交片修订号，也不作为通过或导出的依据。
  progress?: { id: string; summary: string; revision: number };
};
const token = {
  revision: z.number().int().nonnegative(),
  versionId: z.string().uuid(),
};
export const TuneRequest = z
  .object({
    ...token,
    change: Tweak.optional(),
    restore: z.string().uuid().optional(),
  })
  .strict()
  .refine((o) => !!o.change !== !!o.restore);
export const ReviewDecision = z.discriminatedUnion("action", [
  z.object({ ...token, action: z.literal("note"), ...note.shape }).strict(),
  z
    .object({
      ...token,
      action: z.literal("remove"),
      noteId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      ...token,
      action: z.literal("design-note"),
      text: z.string().trim().max(1200),
    })
    .strict(),
  z.object({ ...token, action: z.literal("revise") }).strict(),
  z.object({ ...token, action: z.literal("pass") }).strict(),
  z.object({ ...token, action: z.literal("reopen") }).strict(),
  z.object({ ...token, action: z.literal("export") }).strict(),
]);

// 短于 15 秒的原话不通过循环或补黑拉长。审核样片的时长基于实际通过的粗剪。
export function sampleTarget(s: ReviewState) {
  return Math.min(
    15,
    s.versions.find((v) => v.stage === "rough" && v.decision === "pass")?.check
      .durationSec ?? 15,
  );
}

// 纯风格意见不改变视频和时间码。沿用原粗剪，更新方案后仍在同一页待审。
export const PreviewToken = z.string().regex(/^draft-[a-zA-Z0-9]{6}$/);
export const UpdateDesign = z
  .object({ ...token, ...planFields, preview: PreviewToken.optional() })
  .strict();
export function needsDesignOnly(s: ReviewState) {
  const v = s.versions.at(-1);
  return (
    s.stage === "rough" &&
    s.phase === "working" &&
    v?.decision === "revise" &&
    !!v.designNote &&
    !v.notes.length
  );
}
export function currentPlan(s: ReviewState) {
  return s.versions
    .slice()
    .reverse()
    .find((v) => v.stage === "rough")?.visualPlan;
}
