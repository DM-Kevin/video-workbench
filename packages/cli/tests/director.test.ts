import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { it, expect } from "vitest";
import { compileDirectorPlan } from "@workbench/schema";
import {
  ProjectStore,
  read,
  write,
} from "../../../apps/server/src/store/project-store";
import { createAgentTaskPack } from "../../../apps/server/src/tasks/task-pack";
import { direct } from "../src/direct";

function fixture() {
  const store = new ProjectStore(mkdtempSync("../../projects/direct-"));
  const d = store.createProject("voice", "练习");
  const t = store.loadTimeline("voice");
  t.source.cutSegments = [
    {
      id: "cut",
      srcStartSec: 0,
      srcEndSec: 13,
      outStartFrame: 0,
      outEndFrame: 390,
    },
  ];
  const frames = [0, 53, 105, 185, 255, 300, 345, 390];
  t.captions = frames.slice(1).map((endFrame, i) => ({
    id: "c" + i,
    text: "测试",
    highlightWords: [],
    words: [],
    startFrame: frames[i],
    endFrame,
  }));
  return { d, store, t };
}
const plan = () => read("../../examples/director/codex.json");
it.each(["antigravity", "codex"])(
  "同稿试剪 %s 保留底片并把音效落在可见动作帧",
  (id) => {
    const { t } = fixture();
    const input = read("../../examples/director/" + id + ".json");
    const out = compileDirectorPlan(t, input);
    expect(out.source).toEqual(t.source);
    expect(out.captions).toEqual(t.captions);
    expect(out.scenes.map((s) => [s.startFrame, s.endFrame])).toEqual([
      [0, 105],
      [105, 255],
      [255, 390],
    ]);
    expect(out.audio.sfxCues.map((s) => s.frame)).toEqual([
      12, 105, 255, 300, 345,
    ]);
    expect(out.factsToVerify.length).toBe(input.beats[1].claims.length);
    expect(out.factsToVerify.every((f) => !f.verified)).toBe(true);
    expect(t.scenes).toEqual([]);
  },
);
it("不等长讲解步骤跟随字幕，拒绝跳过、重复和错误的字幕", () => {
  const { t } = fixture();
  t.captions[4].endFrame = t.captions[5].startFrame = 279;
  expect(compileDirectorPlan(t, plan()).audio.sfxCues.at(-2)?.frame).toBe(279);
  for (const id of ["c1", "c3", "x"]) {
    const p = plan();
    p.beats[1].from = id;
    expect(() => compileDirectorPlan(t, p)).toThrow("连续覆盖");
  }
  const q = plan();
  q.beats.pop();
  expect(() => compileDirectorPlan(t, q)).toThrow("遗漏");
  const z = plan();
  z.beats[2].props.stepOffsets = [0, 9, 135];
  expect(() => compileDirectorPlan(t, z)).toThrow("步骤帧");
});
it("仅分镜任务可提交，演练不写文件，旧任务不能重复覆盖", async () => {
  const { d, t, store } = fixture();
  // 这里测试提交语义，不使用实际媒体，首帧有标题且不会请求视频解码。
  writeFileSync(t.source.cutVideoPath, "fixture");
  store.saveTimeline("voice", t, "test");
  const { taskPath } = await createAgentTaskPack(d, {
    kind: "plan_storyboard",
  });
  const { directorPlanPath, patchPath } = read(taskPath);
  const p = plan();
  p.beats[1] = { ...p.beats[1], templateId: "aroll_camera" };
  delete p.beats[1].asset;
  write(directorPlanPath, p);
  expect((await direct(taskPath, directorPlanPath)).applied).toBe(false);
  expect(existsSync(patchPath)).toBe(false);
  expect(store.loadTimeline("voice")).toEqual(t);
  const qa = await createAgentTaskPack(d, { kind: "visual_qa" });
  await expect(direct(qa.taskPath, directorPlanPath, true)).rejects.toThrow(
    "v2 分镜",
  );
  expect((await direct(taskPath, directorPlanPath, true)).applied).toBe(true);
  expect(store.loadTimeline("voice").scenes.length).toBe(3);
  await expect(direct(taskPath, directorPlanPath, true)).rejects.toThrow(
    "过期",
  );
});

it("连续推演可独立选择构图、字幕和声音，不要求三段式结构", () => {
  const { t } = fixture();
  const p = read("../../examples/director/echo.json");
  p.beats[0].through = "c6";
  const out = compileDirectorPlan(t, p);
  expect(out.scenes).toHaveLength(1);
  expect(out.meta.direction).toEqual({
    backdrop: "blueprint",
    caption: "plain",
  });
  expect(out.audio.sfxCues.map((c) => c.frame)).toEqual([137, 217, 347]);
  p.beats[0].sfx = [];
  expect(compileDirectorPlan(t, p).audio.sfxCues).toHaveLength(0);
  p.beats[0].sfx = [{ id: "pop", wordId: "word1", volumeDb: -19 }];
  expect(() => compileDirectorPlan(t, p)).toThrow("音效锚点");
  t.captions[1].words = [
    { wordId: "word1", word: "测试", startFrame: 55, endFrame: 65 },
  ];
  expect(compileDirectorPlan(t, p).audio.sfxCues[0]).toMatchObject({
    frame: 55,
    volumeDb: -19,
  });
  p.beats[0].props.events[1].to = 8;
  expect(() => compileDirectorPlan(t, p)).toThrow("有效节点");
});
