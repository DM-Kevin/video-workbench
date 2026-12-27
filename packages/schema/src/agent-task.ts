import { z } from "zod";
import {
  TimelineProjectSchema,
  SceneItemSchema,
  ImageSchema,
} from "./timeline";
import { CommonTemplateLayoutSchema } from "./layout";
const id = z.string().min(1);
export const AgentTaskRequestSchema = z
  .object({
    kind: z.enum([
      "plan_storyboard",
      "generate_images",
      "apply_annotation",
      "visual_qa",
    ]),
    runMode: z.enum(["agent_pack", "auto_api"]).optional(),
    frame: z.number().int().nonnegative().optional(),
    sceneId: id.optional(),
    box: z
      .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
      .optional(),
    instruction: id.optional(),
  })
  .strict()
  .refine(
    (a) =>
      a.kind !== "apply_annotation" ||
      (a.frame != null && a.sceneId && a.box && a.instruction),
    "批注缺少目标或意见",
  );
export const TimelinePatchSchema = z
  .discriminatedUnion("mode", [
    z
      .object({
        mode: z.literal("replace_full"),
        timeline: TimelineProjectSchema,
      })
      .strict(),
    z
      .object({
        mode: z.literal("upsert_scenes"),
        scenes: SceneItemSchema.array().min(1),
      })
      .strict(),
    z
      .object({
        mode: z.literal("update_scene_props"),
        sceneId: id,
        layout: CommonTemplateLayoutSchema.partial().optional(),
        props: z.record(z.unknown()).optional(),
      })
      .strict(),
    z
      .object({
        mode: z.literal("attach_images"),
        images: z
          .array(z.object({ sceneId: id, imageAsset: ImageSchema }).strict())
          .min(1),
      })
      .strict(),
  ])
  .refine(
    (p) =>
      p.mode !== "update_scene_props" ||
      Object.keys({ ...p.props, ...p.layout }).length,
    "缺少修改内容",
  );
const issue = z.object({
  code: id,
  message: id,
  sceneId: id.optional(),
  captionId: id.optional(),
  startFrame: z.number().optional(),
  endFrame: z.number().optional(),
});
export const QaReportSchema = z.object({
  passed: z.boolean(),
  errors: issue.array(),
  warnings: issue.array(),
});
export type QaReport = z.infer<typeof QaReportSchema>;
export type QaIssue = z.infer<typeof issue>;
