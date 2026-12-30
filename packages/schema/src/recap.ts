import type { ReviewState, ReviewVersion } from "./review";

// 只根据已退回的事实串联修改前后。草稿、已撤销批注、没有退回的通过记录都不算返工。
// 主题只为定位相似问题，允许一条反馈涉及多件事。不猜审美倾向，也不把“提到”解释成“做错”。
const topics = [
  ["封面与开场", /封面|片头|开场|开头|首帧/],
  ["声音层次", /音效|配乐|音乐|混音|听不清|音量|人声|太干|BGM/i],
  [
    "剪点与同步",
    /不同步|口型|嘴型|音画|断句|剪点|停顿|呼吸|卡点|重录|口误|误删/,
  ],
  ["字幕与可读性", /字幕|字号|字太|看不清|字小|认不清|读不完|错字/],
  ["构图与风格", /配色|画风|风格|背景|布局|构图|遮挡|挡住|位置|真人|头像/],
  ["动作与节奏", /动效|动画|转场|节奏|太快|太慢|停留|跳字/],
] as const;

export type Rework = {
  stage: ReviewVersion["stage"];
  from: string;
  to?: string;
  scope: "方案" | "预览" | "画面";
  text: string;
  timeSec?: number;
  response?: string;
  topics: string[];
};
export function reviewChanges(state: ReviewState) {
  const changes: Rework[] = [];
  for (const [i, v] of state.versions.entries()) {
    const record = (
      scope: Rework["scope"],
      text: string,
      to?: ReviewVersion,
      response?: string,
      timeSec?: number,
    ) => {
      const matches = topics
        .filter(([, re]) => re.test(text))
        .map(([name]) => name);
      changes.push({
        stage: v.stage,
        from: v.id,
        to: to?.id,
        scope,
        text,
        timeSec,
        response,
        topics: matches.length ? matches : ["其他"],
      });
    };
    // 仅改设计时视频编号不会变，按方案历史找紧接着的那一稿，不能一律指向最终稿。
    const drafts = v.earlierDesigns ?? [];
    drafts.forEach((draft, j) => {
      const plan = j + 1 < drafts.length ? drafts[j + 1].plan : v.visualPlan;
      record(
        "方案",
        draft.feedback,
        v,
        plan && [plan.text, plan.detail].filter(Boolean).join(" "),
      );
    });
    if (v.decision !== "revise") continue;
    const next = state.versions[i + 1];
    const response = next?.stage === v.stage ? next : undefined;
    if (v.designNote)
      record(
        v.stage === "sample" ? "预览" : "方案",
        v.designNote,
        response,
        response?.summary,
      );
    for (const n of v.notes)
      record("画面", n.text, response, response?.summary, n.timeSec);
  }
  return changes;
}
