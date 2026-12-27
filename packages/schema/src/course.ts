import { z } from "zod";
import { measureDisplayChars, type SFX_HIT_OFFSET_MS } from "./utils";

// 只接收教学所需的展示字段。即使文件名碰巧与本机重名，演示也不会去读写文件。
const text = (width: number) =>
  z
    .string()
    .trim()
    .min(1)
    .regex(/^[^\x00-\x1f\x7f]+$/, "请用单行文字")
    .refine(
      (v) => measureDisplayChars(v) <= width,
      "排版超宽，上限为 " + width + " 个汉字等效宽度",
    );
const file = (width: number) =>
  text(width).refine(
    (v) => !/[\\/:]/.test(v) && !/^\.{1,2}$/.test(v),
    "只填显示名称，不填路径",
  );
const row = z
  .object({
    source: file(13),
    copy: file(13),
    group: file(6),
    values: z.tuple([text(8), text(8), text(8)]),
  })
  .strict();
export const LessonSchema = z
  .object({
    version: z.literal(1),
    topic: text(16),
    left: text(12),
    right: text(12),
    folder: file(12),
    ledger: file(14),
    sourceNote: text(100),
    question: text(42),
    fields: z.tuple([text(6), text(6), text(6)]),
    rows: row.array().min(3).max(20),
    pace: z.number().min(0.75).max(1.5).default(1),
  })
  .strict()
  .superRefine((data, ctx) => {
    // 同一条样本要能完成手改名、批量另存、最后抽查。忽略大小写和 Unicode 编码差异避免同名误导。
    const names = new Set<string>();
    data.rows.forEach((r, i) => {
      for (const k of ["source", "copy"] as const) {
        const n = r[k].normalize("NFC").toLowerCase();
        if (names.has(n))
          ctx.addIssue({
            code: "custom",
            path: ["rows", i, k],
            message: "原件与副本名称都要唯一",
          });
        names.add(n);
      }
    });
    const count = new Set(data.rows.map((r) => r.group)).size;
    if (count < 2 || count > 4)
      ctx.addIssue({
        code: "custom",
        path: ["rows"],
        message: "分类演示需要 2–4 个组",
      });
    if (new Set([...data.fields, "分类", "副本名"]).size !== 5)
      ctx.addIssue({
        code: "custom",
        path: ["fields"],
        message: "列名须互异，分类和副本名由系统生成",
      });
    if (data.left === data.right)
      ctx.addIssue({
        code: "custom",
        path: ["right"],
        message: "两条路径须有不同名称",
      });
  });
export type Lesson = z.infer<typeof LessonSchema>;
export type Side = "A" | "B";
export const lessonFps = 30;
type Cue = [number, keyof typeof SFX_HIT_OFFSET_MS];
type Beat = [string, number, string, string, ...Cue[]];

// 秒数是原速分镜内的时间。先换算绝对帧再作差，避免非整数倍调速时跨镜累计舍入误差。
// 同一组事件驱动光标、界面状态、音效和审核帧，修改节奏无需再维护第二条音频时间线。
export function lessonPlan(data: Lesson, side: Side) {
  const n = data.rows.length;
  const beats: Beat[] =
    side === "A"
      ? [
          ["start", 3, "收到一批文件，", "先看原名", [0.6, "pop"]],
          [
            "drag",
            7,
            "选出 3 份，",
            "逐个拖进聊天框",
            [1.83, "pop"],
            [3.22, "pop"],
            [4.61, "pop"],
            [6.35, "click"],
          ],
          [
            "copy",
            5,
            "表格出来了，",
            "复制这三行",
            [0.55, "pop"],
            [3.86, "click"],
          ],
          [
            "paste",
            5,
            "回到本地工作表，",
            "粘贴数据",
            [0.95, "click"],
            [1.85, "pop"],
          ],
          [
            "rename",
            10,
            "回到文件夹，",
            "还要手动改名",
            [1, "click"],
            [2.85, "click"],
            [6.12, "chime"],
          ],
        ]
      : [
          [
            "start",
            4,
            "还是这 " + n + " 份，",
            "这次选整个文件夹",
            [0.6, "pop"],
          ],
          [
            "choose",
            7,
            "限定范围，",
            "只允许访问练习目录",
            [2.2, "click"],
            [5.7, "click"],
          ],
          [
            "prompt",
            12,
            "先交代清楚，",
            "预览后再执行",
            [1, "tick"],
            [4.2, "tick"],
            [7.6, "tick"],
            [11, "click"],
          ],
          [
            "scan",
            9,
            "逐份读取，",
            "找出第一份原件",
            [1, "tick"],
            [6.35, "pop"],
            [7.8, "click"],
          ],
          [
            "extract",
            8,
            "打开原件，",
            "逐项提取信息",
            [1.55, "tick"],
            [2.95, "tick"],
            [4.35, "tick"],
            [5.75, "pop"],
          ],
          [
            "approve",
            13,
            "先核对原名、副本名，",
            "再确认去向",
            [1.25, "tick"],
            [4.8, "tick"],
            [8.35, "tick"],
            [11.55, "click"],
          ],
          [
            "archive",
            12,
            "确认后，",
            "把副本放进对应文件夹",
            ...data.rows.map((_, i): Cue => [
              1.8 + (8.4 * i) / (n - 1),
              i === n - 1 ? "chime" : "tick",
            ]),
          ],
          [
            "folder",
            8,
            "打开分类目录，",
            "找到改名后的副本",
            [1.45, "click"],
            [3.8, "pop"],
            [6.85, "click"],
          ],
          [
            "ledger",
            9,
            "打开台账，",
            "抽查第一行",
            [1.2, "pop"],
            [5.52, "click"],
          ],
          [
            "verify",
            8,
            "回到同一份原件，",
            "逐项核对台账",
            [1.25, "tick"],
            [2.55, "tick"],
            [3.85, "tick"],
            [5.15, "tick"],
            [6.1, "chime"],
          ],
        ];
  const frame = (sec: number) => Math.round(sec * data.pace * lessonFps);
  let time = 0;
  const shots = beats.map(([id, seconds, title, focus, ...cues]) => {
    const start = time,
      from = frame(start);
    time += seconds;
    return {
      id,
      title,
      focus,
      from,
      frames: frame(time) - from,
      events: cues.map(([sec, sfx]) => ({
        frame: frame(start + sec) - from,
        sfx,
      })),
    };
  });
  return { side, shots, duration: frame(time) };
}
export type Shot = ReturnType<typeof lessonPlan>["shots"][number];
