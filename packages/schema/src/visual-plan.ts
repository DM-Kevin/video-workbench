import { z } from "zod";
import entries from "../../../skills/motion-director/references/styles.json";

// 风格库只有一份。独立技能、CLI 与工作台读取同一份描述。它描述画面的可选做法，
// 不决定画面必须用什么工具实现，也不限制导演自己设计或混用其他风格。
export const styleLibrary = z
  .array(
    z
      .object({
        id: z.string().regex(/^[a-z0-9-]+$/),
        name: z.string().trim().min(1),
        use: z.string().trim().min(1),
        colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).min(1),
        text: z.string().trim().min(1),
      })
      .strict(),
  )
  .parse(entries);
export type VisualPlan = {
  styleId?: string;
  name: string;
  colors?: string[];
  text: string;
  detail?: string;
};
export const planFields = {
  style: z.string().trim().max(80).optional(),
  design: z.string().trim().max(600).optional(),
};
export type PlanInput = { style?: string; design?: string };

// 存下本轮的完整文字和配色。之后即使技能更新、库里改名，也能还原用户当时确认的方案。
export function makeVisualPlan(input: PlanInput): VisualPlan {
  const { style, design } = z.object(planFields).strict().parse(input);
  if (style) {
    const entry = styleLibrary.find((x) => x.id === style || x.name === style);
    if (!entry)
      throw Error(
        "风格库中找不到该方案。用 pnpm jingxu styles 查看，或用 --design 说明自拟方向。",
      );
    return {
      styleId: entry.id,
      name: entry.name,
      text: entry.text,
      colors: [...entry.colors],
      ...(design ? { detail: design } : {}),
    };
  }
  if (!design)
    throw Error(
      "交粗剪时请附样片视觉方案。用 --design 写本期构想，或用 --style 指定风格库名称。",
    );
  return { name: "本期原创", text: design };
}

export function visualSummary(p: VisualPlan) {
  return (
    (p.styleId ? "样片拟用「" + p.name + "」。" : "样片准备这样做。") +
    p.text +
    (p.detail ? " " + p.detail : "")
  );
}
