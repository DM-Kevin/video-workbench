import { z } from "zod";
import { hex } from "./layout";
const t = z.string().trim().min(1),
  n = z.number().finite(),
  u = n.min(0).max(1);
export const BuiltinTemplateIdSchema = z.enum([
  "hook_title",
  "keyword_callout",
  "concept_analogy",
  "step_flow",
  "data_metric",
  "comparison_split",
  "screenshot_spotlight",
  "cta_outro",
  "signal_path",
]);
export type BuiltinTemplateId = z.infer<typeof BuiltinTemplateIdSchema>;
export const TemplatePropSchemas = {
  hook_title: z
    .object({
      title: t,
      highlight: t,
      badge: t,
      glowColor: hex.optional(),
      impact: n.min(0.1).max(2).optional(),
    })
    .strict(),
  keyword_callout: z
    .object({ keyword: t, description: t.max(12), icon: t })
    .strict(),
  concept_analogy: z
    .object({
      left: t,
      right: t,
      arrow: z.enum(["→", "↔", "≈"]),
      leftIcon: t,
      rightIcon: t,
    })
    .strict(),
  step_flow: z
    .object({
      steps: z
        .array(z.object({ title: t, description: t }).strict())
        .min(3)
        .max(5),
      activeIndex: n.int().min(0).max(4),
      // 有逐句锚点时允许不等长步骤，让图形和音效共用镜头内帧号。
      stepOffsets: n.int().nonnegative().array().min(1).max(5).optional(),
      direction: z.enum(["row", "column"]),
    })
    .strict(),
  data_metric: z
    .object({
      value: n,
      unit: t,
      comparison: n,
      source: t,
      bars: n.nonnegative().array().min(1).max(12),
    })
    .strict(),
  comparison_split: z
    .object({
      leftTitle: t,
      rightTitle: t,
      leftPoints: t.array().min(1),
      rightPoints: t.array().min(1),
      winner: z.enum(["left", "right"]),
    })
    .strict(),
  screenshot_spotlight: z
    .object({
      imagePath: z.string(),
      focus: z
        .object({ x: u, y: u, w: u.positive(), h: u.positive() })
        .strict(),
      zoom: n.min(1).max(3),
      label: t,
    })
    .strict(),
  signal_path: z
    .object({
      title: t,
      nodes: z
        .array(
          z.object({ label: t, x: u, y: u, symbol: t.optional() }).strict(),
        )
        .min(2)
        .max(6),
      events: z
        .array(
          z
            .object({
              from: n.int().min(0),
              to: n.int().min(0),
              label: t,
              at: n.int().nonnegative(),
            })
            .strict(),
        )
        .min(1)
        .max(8),
    })
    .strict(),
  cta_outro: z.object({ action: t, subtitle: t, icon: t }).strict(),
};
const examples: Record<BuiltinTemplateId, Record<string, unknown>> = {
  hook_title: {
    title: "看不懂 GitHub？",
    highlight: "一招秒变中文",
    badge: "AI 实操",
    impact: 1,
    glowColor: "#2563EB",
  },
  keyword_callout: { keyword: "Star", description: "收藏好项目", icon: "★" },
  concept_analogy: {
    left: "GitHub Star",
    right: "点赞",
    arrow: "≈",
    leftIcon: "☆",
    rightIcon: "♡",
  },
  step_flow: {
    steps: ["进入项目", "找到按钮", "点击收藏"].map((title, i) => ({
      title,
      description: ["打开首页", "看右上角", "确认点亮"][i],
    })),
    activeIndex: 1,
    direction: "column",
  },
  data_metric: {
    value: 85,
    unit: "%",
    comparison: 60,
    source: "示例数据",
    bars: [24, 45, 60, 85],
  },
  comparison_split: {
    leftTitle: "之前",
    rightTitle: "现在",
    leftPoints: ["手动搜索"],
    rightPoints: ["一键直达"],
    winner: "right",
  },
  screenshot_spotlight: {
    imagePath: "",
    focus: { x: 0.4, y: 0.2, w: 0.4, h: 0.3 },
    zoom: 1.3,
    label: "点击这里",
  },
  signal_path: {
    title: "消息走到了哪一步？",
    nodes: [
      { label: "我", x: 0.1, y: 0.65 },
      { label: "中转站", x: 0.5, y: 0.1 },
      { label: "收件人", x: 0.9, y: 0.65 },
    ],
    events: [
      { from: 0, to: 1, label: "发出消息", at: 0 },
      { from: 1, to: 2, label: "送达对方", at: 30 },
      { from: 2, to: 0, label: "收到回执", at: 60 },
    ],
  },
  cta_outro: { action: "收藏再练一次", subtitle: "下期继续拆解", icon: "↗" },
};
export const TEMPLATE_DICTIONARY = BuiltinTemplateIdSchema.options.map(
  (id, i) => ({
    id,
    nameZh:
      "开场钩子 关键词 类比 步骤 数据 对比 截图聚焦 行动号召 原理推演".split(
        " ",
      )[i],
    whenToUse:
      "前三秒直出痛点 口播中强调术语 用熟悉事物解释新概念 分解操作流程 突出量化结果 展示前后差异 指引界面操作 收尾引导行动 解释传导、反馈和因果".split(
        " ",
      )[i],
    defaultDurationSec: [3, 2, 4, 5, 3, 4, 4, 3, 6][i],
    exampleProps: examples[id],
  }),
);
