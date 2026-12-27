import { it, expect, vi } from "vitest";
import { mkdtempSync, existsSync } from "node:fs";
import { recordEvidence } from "../src/qa/evidence";
import { ProjectStore, read, write } from "../src/store/project-store";
import { createAgentTaskPack } from "../src/tasks/task-pack";
import { optionalRunner } from "../src/ai/optional-runner";
import { TEMPLATE_DICTIONARY, DEFAULT_LAYOUT } from "@workbench/schema";
it("未配置退回任务包，模拟生图响应只物化确认的提示词", async () => {
  const store = new ProjectStore(mkdtempSync("../../projects/runner-")),
    d = store.createProject("r", "配图"),
    t = store.loadTimeline("r");
  t.scenes = [
    {
      id: "img",
      kind: "motion_broll",
      mode: "fullscreen",
      templateId: "screenshot_spotlight",
      startFrame: 0,
      endFrame: 30,
      layout: DEFAULT_LAYOUT,
      props: TEMPLATE_DICTIONARY[6].exampleProps,
      transitionIn: "wipe",
      imageAsset: { status: "prompt_draft", prompt: "蓝色海面" },
    },
  ];
  store.saveTimeline("r", t, "edit");
  const { taskPath } = await createAgentTaskPack(d, {
    kind: "generate_images",
  });
  vi.stubEnv("AUTO_RUN_CODEX_CLI", "false");
  vi.stubEnv("DIRECTOR_BASE_URL", "");
  try {
    expect(await optionalRunner(taskPath)).toEqual({ mode: "agent_pack_only" });
    vi.stubEnv("DIRECTOR_BASE_URL", "https://local.invalid/v1");
    vi.stubEnv("DIRECTOR_API_KEY", "test-only");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        expect(url).toContain("/images/generations");
        return Response.json({
          data: [
            {
              b64_json:
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN9sAAAAASUVORK5CYII=",
            },
          ],
        });
      }),
    );
    await optionalRunner(taskPath);
    const s = store.loadTimeline("r").scenes[0];
    expect(s.kind === "motion_broll" && s.imageAsset?.status).toBe("ready");
    expect("props" in s && existsSync(d + "/" + s.props.imagePath)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("HTTP 视觉复核包含布局、九宫格、接缝与节奏报告，没有图时提示补做且不调用模型", async () => {
  const store = new ProjectStore(mkdtempSync("../../projects/runner-"));
  const d = store.createProject("review", "复核");
  const pack = async () =>
    (await createAgentTaskPack(d, { kind: "visual_qa" })).taskPath;
  vi.stubEnv("AUTO_RUN_CODEX_CLI", "false");
  vi.stubEnv("DIRECTOR_BASE_URL", "https://local.invalid/v1");
  vi.stubEnv("DIRECTOR_API_KEY", "test-only");
  const mock = vi.fn(async (_url: string, opts: RequestInit) => {
    const content = JSON.parse(String(opts.body)).messages[1].content;
    const context = JSON.parse(content[0].text);
    expect(context.contract.join(" ")).toContain(
      "export const CommonTemplateLayoutSchema",
    );
    expect(context.paceReport.file).toBe("sample.mp4");
    expect(content.filter((c: any) => c.type === "image_url")).toHaveLength(2);
    return Response.json({
      choices: [{ message: { content: '{"summary":"检查完成"}' } }],
    });
  });
  vi.stubGlobal("fetch", mock);
  try {
    vi.stubEnv("DIRECTOR_BASE_URL", "");
    await expect(optionalRunner(await pack())).resolves.toEqual({
      mode: "agent_pack_only",
    });
    vi.stubEnv("DIRECTOR_BASE_URL", "https://local.invalid/v1");
    await expect(optionalRunner(await pack())).rejects.toThrow(/九宫格/);
    expect(mock).not.toHaveBeenCalled();
    const paths = {
      contactSheet: d + "/qa/contact_sheet.png",
      joinsStrip: d + "/qa/joins_strip.png",
      paceReport: d + "/qa/pace_report.json",
    };
    for (const p of [paths.contactSheet, paths.joinsStrip])
      write(p, "本地模拟图片");
    write(paths.paceReport, { file: "sample.mp4" });
    const render = d + "/exports/sample.mp4";
    write(render, "本地模拟样片");
    const timeline = store.loadTimeline("review");
    for (const p of [paths.contactSheet, paths.joinsStrip, render])
      recordEvidence(p, timeline);
    recordEvidence(paths.paceReport, timeline, render);
    const taskPath = await pack();
    expect(read(taskPath).missingEvidence).toEqual([]);
    expect(await optionalRunner(taskPath)).toMatchObject({
      review: { summary: "检查完成" },
    });
    expect(store.listSnapshots("review")).toHaveLength(0);
    timeline.meta.title = "新版";
    store.saveTimeline("review", timeline, "edit");
    await expect(optionalRunner(taskPath)).rejects.toThrow(/过期/);
    const newer = read(await pack());
    expect(newer.contactSheet).toBeUndefined();
    expect(newer.missingEvidence).toEqual(["contactSheet", "paceReport"]);
    expect(mock).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("通过本地 Codex 自动复核时使用只读模式并把意见传回页面", async () => {
  const store = new ProjectStore(mkdtempSync("../../projects/runner-"));
  const d = store.createProject("review", "复核");
  const sheet = d + "/qa/contact_sheet.png";
  write(sheet, "模拟九宫格");
  recordEvidence(sheet, store.loadTimeline("review"));
  const { taskPath, copyPrompt } = await createAgentTaskPack(d, {
    kind: "visual_qa",
  });
  vi.stubEnv("AUTO_RUN_CODEX_CLI", "true");
  try {
    // 只模拟子进程接口，测试不得真实调用外部 Agent。
    const media = await import("../src/media/ffmpeg");
    const run = vi
      .spyOn(media, "run")
      .mockResolvedValue({ stdout: "待查节奏", stderr: "" });
    const result = await optionalRunner(taskPath, copyPrompt);
    expect(run.mock.calls[0][1]).toEqual([
      "exec",
      "--sandbox",
      "read-only",
      copyPrompt,
    ]);
    expect(result).toMatchObject({
      mode: "codex",
      review: { summary: "待查节奏", missingEvidence: ["paceReport"] },
    });
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});
