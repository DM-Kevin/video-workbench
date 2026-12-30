import { z } from "zod";

// 分层是可选的交接格式。动画、复杂排版等仍可留在任意创作引擎中，使用定位对象即可。
// 所有时间相对于未裁头的底片，坐标为左上角和宽高占画面的比例。对象编号跨返修保持稳定。
const key = z.string().regex(/^[a-zA-Z0-9_\-\u4e00-\u9fff]{1,64}$/);
const unit = z.number().finite().min(0).max(1);
const seconds = z.number().finite().min(0).max(86400);
const gain = z.number().finite().min(-60).max(12);
const area = { x: unit, y: unit, w: unit.positive(), h: unit.positive() };
const source = z.string().trim().min(1).max(2048);
const content = z.string().trim().min(1).max(320);
const size = z.number().min(0.005).max(0.4);
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const common = {
  id: key,
  label: z.string().trim().min(1).max(100),
  start: seconds,
  end: seconds,
  cue: z.string().trim().max(500).optional(),
};
const hidden = z.boolean().default(false);
const audio = { ...common, src: source, gain: gain.default(0), hidden };
export const Layer = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("region"), ...area }).strict(),
  z
    .object({
      ...common,
      kind: z.literal("text"),
      ...area,
      text: content,
      size,
      color: color.default("#ffffff"),
      hidden,
    })
    .strict(),
  z
    .object({
      ...common,
      kind: z.literal("image"),
      ...area,
      src: source,
      hidden,
    })
    .strict(),
  z
    .object({
      ...common,
      kind: z.literal("video"),
      ...area,
      src: source,
      hidden,
    })
    .strict(),
  z
    .object({
      ...audio,
      kind: z.literal("music"),
      duck: z.boolean().default(false),
    })
    .strict(),
  z.object({ ...audio, kind: z.literal("sfx") }).strict(),
]);
export type FilmLayer = z.infer<typeof Layer>;
export const FilmLayers = z
  .array(Layer)
  .max(1500)
  .superRefine((list, ctx) => {
    const ids = new Set<string>();
    const issue = (message: string) =>
      ctx.addIssue({ code: "custom", message });
    for (const l of list) {
      if (ids.has(l.id)) issue("重复的对象编号 " + l.id);
      ids.add(l.id);
      if (l.end <= l.start) issue(l.id + " 的结束时间应晚于开始时间");
      if ("x" in l && (l.x + l.w > 1.000001 || l.y + l.h > 1.000001))
        issue(l.id + " 超出画面");
    }
    if (list.filter((l) => l.kind !== "region").length > 64)
      issue("快捷合成最多 64 层，复杂场景请预渲染并使用 region 标记对象");
  });

// 人工修改只保存差量。独立检查字段归属，避免一次换字把导演下一稿的位置、颜色也锁死。
const edit = z
  .object({
    ...area,
    text: content,
    size,
    color,
    gain,
    hidden: z.boolean(),
    src: source,
  })
  .partial()
  .strict();
export const Tweak = z.union([
  z.object({ id: key, values: edit }).strict(),
  z
    .object({
      id: z.literal("$film"),
      values: z
        .object({ gain, head: seconds, tail: seconds })
        .partial()
        .strict(),
    })
    .strict(),
]);
export type Tweak = z.infer<typeof Tweak>;
export type FilmSource = {
  base: string;
  duration: number;
  layers: FilmLayer[];
  hashes: Record<string, string>;
  tweaks: Tweak[];
};
export function effective(f: FilmSource) {
  const layers = FilmLayers.parse(
    f.layers.map((l) => {
      const change = f.tweaks.find((t) => t.id === l.id);
      return { ...l, ...change?.values };
    }),
  );
  for (const t of f.tweaks) {
    if (t.id === "$film") continue;
    const prev = f.layers.find((l) => l.id === t.id);
    if (
      !prev ||
      prev.kind === "region" ||
      Object.keys(t.values).some((k) => !Object.hasOwn(prev, k))
    )
      throw Error("人工修改无法应用，请核对对象 " + t.id);
  }
  const main = f.tweaks.find((t) => t.id === "$film");
  return {
    layers,
    head: 0,
    tail: 0,
    gain: 0,
    ...(main?.id === "$film" ? main.values : {}),
  };
}
export function activeLayers(
  f: FilmSource | undefined,
  time: number,
  end?: number,
) {
  if (!f) return [];
  const { layers, head } = effective(f);
  return layers.filter(
    (l) =>
      (end === undefined ? l.start <= time + head : l.start < end + head) &&
      time + head < l.end,
  );
}
