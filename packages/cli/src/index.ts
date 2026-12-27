import { resolve } from "node:path";
import { mkdirSync, mkdtempSync } from "node:fs";
import {
  TimelineProjectSchema,
  LessonSchema,
  lessonPlan,
} from "@workbench/schema";
import {
  assertAsciiPath,
  read,
  write,
} from "../../../apps/server/src/store/project-store";
import { applyTimelinePatchFile } from "./apply-patch";

const usage = `镜序 · 本地工作台
  pnpm workbench compare <案例.json> [--preview | --frames | --render]
  pnpm workbench compare --examples --preview
  pnpm workbench task <项目> plan_storyboard|visual_qa
  pnpm workbench direct <任务.json> <分镜.json> [--frames | --sample | --apply]
  pnpm workbench apply <项目> <补丁.json>
  pnpm workbench validate <项目>
  pnpm workbench qa <项目>
教学片示例见 examples/receipts.json 和 examples/work-orders.json。
compare 默认只检查。--preview 生成离线双屏课件，--frames 生成复核图，--render 另导出 A/B 两条 MP4。
导演交接规则见 skills/workbench-director/SKILL.md。`;

// 所有 Agent 共用同一个编排器。每次生成用独立目录，避免并行换题或重试覆盖已验收的课件。
async function compare(file: string, mode?: string) {
  if (mode && !["--preview", "--frames", "--render"].includes(mode))
    throw Error(usage);
  const files =
    file === "--examples"
      ? ["examples/receipts.json", "examples/work-orders.json"]
      : [file];
  if (files.length > 1 && mode !== "--preview")
    throw Error("多案例仅支持 --preview，请为输出视频指定单个 JSON");
  const cases = files.map((path) => LessonSchema.parse(read(resolve(path))));
  const plans = cases.map((data) =>
    (["A", "B"] as const).map((side) => lessonPlan(data, side)),
  );
  if (!mode) {
    console.log(JSON.stringify({ valid: true, plans: plans[0] }, null, 2));
    return;
  }
  const dir = resolve("projects");
  assertAsciiPath(dir);
  mkdirSync(dir, { recursive: true });
  const out = mkdtempSync(dir + "/comparison-");
  cases.forEach((item, i) =>
    write(
      out +
        (cases.length === 1 ? "/lesson.json" : "/case-" + (i + 1) + ".json"),
      item,
    ),
  );
  write(out + "/plans.json", plans);
  if (mode === "--preview") {
    const { packPreview } =
      await import("../../../apps/web/scripts/pack-preview");
    await packPreview(cases, out + "/preview.html");
    console.log(JSON.stringify({ preview: out + "/preview.html" }));
    return;
  }
  const { renderLesson } =
    await import("../../../apps/server/src/render/course");
  for (const side of ["A", "B"] as const)
    console.log(
      JSON.stringify(
        await renderLesson(
          cases[0],
          side,
          out,
          mode === "--frames" ? "frames" : "render",
        ),
      ),
    );
}

async function main() {
  const [cmd, arg, p, ...more] = process.argv.slice(2);
  if (!cmd || cmd === "--help" || cmd === "-h") return console.log(usage);
  if (
    cmd === "direct" &&
    arg &&
    p &&
    (!more.length ||
      (more.length === 1 &&
        ["--apply", "--sample", "--frames"].includes(more[0])))
  ) {
    const { direct } = await import("./direct");
    return console.log(
      JSON.stringify(
        await direct(
          arg,
          p,
          more[0] === "--frames"
            ? "frames"
            : more[0] === "--sample"
              ? "sample"
              : more[0] === "--apply",
        ),
        null,
        2,
      ),
    );
  }
  if (!arg || more.length) throw Error(usage);
  if (cmd === "compare") return compare(arg, p);
  const d = resolve(arg.includes("/") ? arg : "projects/" + arg);
  assertAsciiPath(d);
  if (cmd === "apply" && p) console.log(await applyTimelinePatchFile(d, p));
  else if (cmd === "task" && (p === "plan_storyboard" || p === "visual_qa")) {
    const { createAgentTaskPack } =
      await import("../../../apps/server/src/tasks/task-pack");
    console.log(
      JSON.stringify(await createAgentTaskPack(d, { kind: p }), null, 2),
    );
  } else if ((cmd === "validate" || cmd === "qa") && !p) {
    const t = TimelineProjectSchema.parse(read(d + "/timeline.json"));
    if (cmd === "validate") console.log("校验通过");
    else {
      const { runHardRulesQa } =
        await import("../../../apps/server/src/qa/rules-validator");
      const report = runHardRulesQa(t, d);
      console.log(JSON.stringify(report, null, 2));
      if (!report.passed) process.exitCode = 1;
    }
  } else throw Error(usage);
}
try {
  await main();
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
