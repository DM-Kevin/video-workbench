import { z } from "zod";
import {
  CommonTemplateLayoutSchema,
  DEFAULT_LAYOUT,
  hex,
  VisualDirectionSchema,
} from "./layout";
import { BuiltinTemplateIdSchema, TemplatePropSchemas } from "./templates";
import {
  duration,
  TimelineProjectSchema,
  type TimelineProject,
  type SceneItem,
} from "./timeline";
import {
  hookHighlightFrame,
  screenshotHitFrame,
  stepFlowHits,
  signalArrival,
} from "./hits";

const text = z.string().trim().min(1);
const anchor = {
  from: text,
  through: text,
  intent: text,
  previewAt: z.number().int().nonnegative().optional(),
  claims: text.array().optional(),
  // 省略用组件默认落点，空数组完全静音，也可让导演对齐选定的重音或手工帧号。
  sfx: z
    .array(
      z
        .object({
          id: z.enum(["click", "tick", "pop", "chime", "swoosh", "whoosh"]),
          offset: z.number().int().nonnegative().optional(),
          wordId: text.optional(),
          volumeDb: z.number().min(-60).max(0).optional(),
        })
        .strict()
        .refine(
          (x) => (x.offset === undefined) !== (x.wordId === undefined),
          "请在镜头内帧和词编号中二选一",
        ),
    )
    .optional(),
};
export const DirectorPlanSchema = z
  .object({
    accentColor: hex,
    direction: VisualDirectionSchema.optional(),
    beats: z
      .array(
        z.union([
          z
            .object({
              ...anchor,
              templateId: z.literal("video_broll"),
              asset: text,
              trimStartSec: z.number().nonnegative().optional(),
            })
            .strict(),
          z
            .object({
              ...anchor,
              templateId: z.literal("aroll_camera"),
              zoomFrom: z.number().min(1).max(1.25).optional(),
              easing: z.enum(["smooth", "snap"]).optional(),
              transitionIn: z.enum(["cut", "zoom_punch", "flash"]).optional(),
              zoomTo: z.number().min(1).max(1.25).optional(),
            })
            .strict(),
          z
            .object({
              ...anchor,
              templateId: BuiltinTemplateIdSchema,
              transitionIn: z
                .enum(["morph", "slide_up", "zoom_in", "wipe"])
                .optional(),
              props: z.record(z.unknown()),
              layout: CommonTemplateLayoutSchema.partial().optional(),
              mode: z
                .enum([
                  "fullscreen",
                  "pip_overlay",
                  "split_top_broll_bottom_aroll",
                ])
                .optional(),
            })
            .strict(),
        ]),
      )
      .min(1),
  })
  .strict();

// Agent 只负责“讲什么、给谁看、用哪个镜头”。时间线从已锁定的粗剪派生，
// 不接受 Agent 自报时长、替换原声或把新增事实预先标成已核验。
export function compileDirectorPlan(t: TimelineProject, input: unknown) {
  const plan = DirectorPlanSchema.parse(input);
  const cs = t.captions,
    total = duration(t);
  if (!t.source.cutSegments.length || !cs.length)
    throw Error("请先锁定粗剪并生成字幕");
  const index = new Map<string, number>();
  cs.forEach((c, i) => {
    if (
      index.has(c.id) ||
      c.startFrame >= c.endFrame ||
      c.endFrame > total ||
      (i > 0 && cs[i - 1].endFrame > c.startFrame)
    )
      throw Error("字幕重复、乱序、重叠或越界 " + c.id);
    index.set(c.id, i);
  });
  const factsToVerify: TimelineProject["factsToVerify"] = [];
  const sfxCues: TimelineProject["audio"]["sfxCues"] = [];
  let cursor = 0;
  const scenes = plan.beats.map((b, i): SceneItem => {
    const id = "beat-" + (i + 1),
      last = index.get(b.through);
    if (index.get(b.from) !== cursor || last === undefined || last < cursor)
      throw Error(
        id +
          " 必须连续覆盖字幕，预期从 " +
          (cs[cursor]?.id ?? "片尾") +
          " 开始",
      );
    const group = cs.slice(cursor, last + 1);
    // 第一镜从第 0 帧开始，句间停顿留给前一镜，末镜覆盖到粗剪末帧。
    const startFrame = cursor === 0 ? 0 : cs[cursor].startFrame;
    cursor = last + 1;
    const endFrame = cs[cursor]?.startFrame ?? total;
    const len = endFrame - startFrame;
    if (b.previewAt !== undefined && b.previewAt >= len)
      throw Error(id + " 风格帧超出镜头");
    const base = {
      id,
      startFrame,
      endFrame,
      anchorWordIds: [
        ...new Set(
          group.flatMap((c) => c.anchorWordIds ?? c.words.map((w) => w.wordId)),
        ),
      ],
    };
    b.claims?.forEach((claim, j) =>
      factsToVerify.push({
        id: id + "-fact-" + (j + 1),
        claim,
        sceneId: id,
        verified: false,
      }),
    );
    const addCue = (
      sfxId: (typeof sfxCues)[number]["sfxId"],
      offset: number,
      volumeDb = -17,
    ) =>
      sfxCues.push({
        id: "cue-" + sfxCues.length,
        frame: startFrame + offset,
        sfxId,
        volumeDb,
      });
    const hit = (id: (typeof sfxCues)[number]["sfxId"], offset: number) => {
      if (!b.sfx) addCue(id, offset);
    };
    for (const cue of b.sfx ?? []) {
      const word = cue.wordId
        ? group.flatMap((c) => c.words).find((w) => w.wordId === cue.wordId)
        : undefined;
      const offset = cue.offset ?? (word ? word.startFrame - startFrame : -1);
      if (offset < 0 || offset >= len)
        throw Error(id + " 音效锚点不在此镜头内");
      addCue(cue.id, offset, cue.volumeDb);
    }
    const templateId = b.templateId;
    if (b.templateId === "aroll_camera")
      return {
        ...base,
        kind: "aroll_camera",
        zoomFrom: b.zoomFrom ?? 1,
        transitionIn: b.transitionIn,
        zoomTo: b.zoomTo ?? 1.05,
        easing: b.easing ?? "smooth",
      };
    if (b.templateId === "video_broll") {
      hit("whoosh", 0);
      return {
        ...base,
        kind: "video_broll",
        videoPath: b.asset,
        trimStartSec: b.trimStartSec ?? 0,
        muted: true,
      };
    }
    const layout = {
      ...DEFAULT_LAYOUT,
      ...(b.mode === "pip_overlay" ? { safeArea: "top" as const } : {}),
      accentColor: plan.accentColor,
      ...b.layout,
    };
    if (b.templateId === "data_metric" && !b.claims?.length)
      throw Error(id + " 数据镜头必须登记 claims");
    const props = TemplatePropSchemas[b.templateId].parse(b.props);
    if ("steps" in props) {
      // 一句讲一步时自动跟随真实语速。其他情况保留显式落点，或使用模板的等分策略。
      const offsets =
        props.stepOffsets ??
        (group.length === props.activeIndex + 1
          ? group.map((c, k) => (k === 0 ? 0 : c.startFrame - startFrame))
          : stepFlowHits(len, props.activeIndex));
      props.stepOffsets = offsets;
      offsets.forEach((offset) => hit("tick", offset));
    }
    if ("events" in props)
      props.events.forEach((event, i) =>
        hit("tick", signalArrival(event.at, props.events[i + 1]?.at ?? len)),
      );
    if (b.mode === "pip_overlay" && b.transitionIn)
      throw Error(id + " 画中画不使用全屏转场");
    if (templateId === "hook_title")
      hit("pop", hookHighlightFrame(len, layout.entranceSpeed));
    if (templateId === "screenshot_spotlight")
      hit("click", screenshotHitFrame(len));
    const scene = { ...base, templateId: b.templateId, props, layout };
    return b.mode === "pip_overlay"
      ? { ...scene, kind: "pip_overlay", arollDimOpacity: 0.22 }
      : {
          ...scene,
          kind: "motion_broll",
          mode: b.mode ?? "fullscreen",
          transitionIn: b.transitionIn ?? "slide_up",
        };
  });
  if (cursor !== cs.length) throw Error("分镜遗漏字幕 " + cs[cursor].id);
  return TimelineProjectSchema.parse({
    ...t,
    meta: plan.direction ? { ...t.meta, direction: plan.direction } : t.meta,
    scenes,
    factsToVerify,
    audio: { ...t.audio, sfxCues },
  });
}
