import { z } from "zod";
import { BuiltinTemplateIdSchema, TemplatePropSchemas } from "./templates";
import { CommonTemplateLayoutSchema, VisualDirectionSchema } from "./layout";
const id = z.string().min(1),
  f = z.number().int().nonnegative(),
  u = z.number().min(0).max(1),
  span = { startFrame: f, endFrame: f },
  base = { id, ...span, anchorWordIds: id.array().optional() },
  template = {
    ...base,
    templateId: BuiltinTemplateIdSchema,
    layout: CommonTemplateLayoutSchema,
    props: z.record(z.unknown()),
  };
export const ImageSchema = z
  .object({
    status: z.enum(["ready", "uploaded", "prompt_draft"]),
    prompt: z.string().optional(),
    assetPath: id.optional(),
  })
  .strict();
export const SceneItemSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        ...base,
        kind: z.literal("aroll_camera"),
        zoomFrom: z.number().positive(),
        zoomTo: z.number().positive(),
        easing: z.enum(["smooth", "snap"]),
        transitionIn: z.enum(["cut", "zoom_punch", "flash"]).optional(),
      })
      .strict(),
    z
      .object({
        ...template,
        kind: z.literal("pip_overlay"),
        arollDimOpacity: u,
      })
      .strict(),
    z
      .object({
        ...template,
        kind: z.literal("motion_broll"),
        mode: z.enum(["fullscreen", "split_top_broll_bottom_aroll"]),
        imageAsset: ImageSchema.optional(),
        transitionIn: z.enum(["morph", "slide_up", "zoom_in", "wipe"]),
      })
      .strict(),
    z
      .object({
        ...base,
        kind: z.literal("video_broll"),
        videoPath: id,
        trimStartSec: z.number().nonnegative(),
        muted: z.literal(true),
        overlayCaption: id.optional(),
      })
      .strict(),
  ])
  .superRefine((s, c) => {
    if (s.endFrame <= s.startFrame)
      c.addIssue({
        code: "custom",
        path: ["endFrame"],
        message: "镜头必须至少一帧",
      });
    if ("props" in s) {
      const r = TemplatePropSchemas[s.templateId].safeParse(s.props);
      if (!r.success)
        for (const i of r.error.issues)
          c.addIssue({ ...i, path: ["props", ...i.path] });
      else if ("events" in r.data) {
        const { events, nodes } = r.data;
        events.forEach((event, i) => {
          if (
            event.at >= s.endFrame - s.startFrame ||
            (i > 0 && event.at <= events[i - 1].at) ||
            !nodes[event.from] ||
            !nodes[event.to]
          )
            c.addIssue({
              code: "custom",
              path: ["props", "events", i],
              message: "传导必须连接有效节点，启动帧递增且不超出镜头",
            });
        });
      } else if ("steps" in r.data && r.data.activeIndex >= r.data.steps.length)
        c.addIssue({
          code: "custom",
          path: ["props", "activeIndex"],
          message: "步骤不存在",
        });
      else if ("steps" in r.data && r.data.stepOffsets) {
        const hits = r.data.stepOffsets;
        if (
          hits.length !== r.data.activeIndex + 1 ||
          hits[0] !== 0 ||
          hits.some(
            (v, i) =>
              v >= s.endFrame - s.startFrame || (i > 0 && v <= hits[i - 1]),
          )
        )
          c.addIssue({
            code: "custom",
            path: ["props", "stepOffsets"],
            message: "步骤帧须从零递增，覆盖讲解节点且不越界",
          });
      }
    }
  });
export type SceneItem = z.infer<typeof SceneItemSchema>;
const cut = z
  .object({
    id,
    srcStartSec: z.number().nonnegative(),
    srcEndSec: z.number().positive(),
    outStartFrame: f,
    outEndFrame: f,
  })
  .strict();
export type CutSegment = z.infer<typeof cut>;
const caption = z
  .object({
    ...base,
    text: id,
    highlightWords: id.array(),
    words: z
      .object({ ...span, wordId: id, word: id })
      .strict()
      .array(),
  })
  .strict();
export type CaptionBlock = z.infer<typeof caption>;
const side = z.union([z.literal(1080), z.literal(1920)]);
export const TimelineProjectSchema = z
  .object({
    version: z.literal("1.0"),
    projectId: id.regex(/^[a-zA-Z0-9_-]+$/),
    meta: z
      .object({
        title: id,
        canvas: z
          .object({ width: side, height: side, fps: z.literal(30) })
          .strict()
          .refine((x) => x.width !== x.height),
        direction: VisualDirectionSchema.optional(),
        stylePreset: z.literal("xiaopu-dark-vibe"),
        previewSampleSeconds: z.number().int().positive(),
      })
      .strict(),
    source: z
      .object({
        rawVideoPath: id,
        cutVideoPath: id,
        previewProxyPath: id,
        cutSegments: cut.array(),
      })
      .strict(),
    factsToVerify: z
      .object({ id, claim: id, sceneId: id, verified: z.boolean() })
      .strict()
      .array(),
    captions: caption.array(),
    scenes: SceneItemSchema.array().refine(
      (a) => new Set(a.map((s) => s.id)).size === a.length,
      "镜头编号重复",
    ),
    audio: z
      .object({
        voiceLufsTarget: z.literal(-14),
        bgm: z
          .object({
            assetPath: id,
            sourceType: z.enum(["bundled_cc0", "user_upload"]),
            bpm: z.number().positive().max(400).optional(),
            firstBeatOffsetSec: z.number().nonnegative().optional(),
            baseVolumeDb: z.number(),
            duckedVolumeDb: z.number(),
            beatFrames: f.array().optional(),
          })
          .strict()
          .optional(),
        sfxCues: z
          .object({
            id,
            frame: f,
            sfxId: z.enum([
              "whoosh",
              "pop",
              "click",
              "chime",
              "swoosh",
              "tick",
            ]),
            volumeDb: z.number(),
          })
          .strict()
          .array(),
      })
      .strict(),
  })
  .strict();
export type TimelineProject = z.infer<typeof TimelineProjectSchema>;
export const duration = (t: TimelineProject) =>
  t.source.cutSegments.at(-1)?.outEndFrame ??
  Math.max(1, ...t.scenes.map((s) => s.endFrame));
