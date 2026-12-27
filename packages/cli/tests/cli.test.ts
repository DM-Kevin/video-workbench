import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createAgentTaskPack } from "../../../apps/server/src/tasks/task-pack";

import { it, expect } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import {
  ProjectStore,
  read,
  write,
} from "../../../apps/server/src/store/project-store";
import { DEFAULT_LAYOUT, TEMPLATE_DICTIONARY } from "@workbench/schema";
import { applyTimelinePatchFile } from "../src/apply-patch";
it("原子拒绝非法补丁并返回字段路径", async () => {
  const store = new ProjectStore(mkdtempSync("../../projects/cli-")),
    d = store.createProject("test", "测试"),
    p = d + "/patch.json";
  const s = {
    id: "a",
    kind: "pip_overlay",
    arollDimOpacity: 0.3,
    templateId: "hook_title",
    layout: DEFAULT_LAYOUT,
    props: TEMPLATE_DICTIONARY[0].exampleProps,
    startFrame: 0,
    endFrame: 30,
  };
  const apply = (o: unknown) => {
    writeFileSync(p, JSON.stringify(o));
    return applyTimelinePatchFile(d, p);
  };
  const { snapshotId, timelinePath } = await apply({
    mode: "upsert_scenes",
    scenes: [s],
  });
  expect(existsSync(d + "/snapshots/" + snapshotId)).toBe(true);
  await apply({
    mode: "update_scene_props",
    sceneId: "a",
    layout: { scale: 1.1 },
  });
  expect(readFileSync(timelinePath, "utf8")).toContain("1.1");
  const before = readFileSync(timelinePath);
  for (const [key, bad] of [
    ["scale", { layout: { ...s.layout, scale: 9.9 } }],
    ["templateId", { templateId: "other" }],
    ["title", { props: {} }],
  ] as const) {
    await expect(
      apply({ mode: "upsert_scenes", scenes: [{ ...s, ...bad }] }),
    ).rejects.toThrow(key);
    expect(readFileSync(timelinePath)).toEqual(before);
  }
});

it("新 Agent 免安装即可找到指引和回写命令，两个进程只能采纳一份同版分镜", async () => {
  const store = new ProjectStore(mkdtempSync("../../projects/cli-"));
  const d = store.createProject("test", "初稿");
  const t = store.loadTimeline("test");
  const packs = await Promise.all(
    [1, 2].map(async (i) => {
      const result = await createAgentTaskPack(d, { kind: "plan_storyboard" });
      const task = read(result.taskPath);
      expect(task.taskVersion).toBe(2);
      expect(task.baseRevision).toMatch(/^[a-f0-9]{64}$/);
      expect(result.copyPrompt).toContain(task.directorGuide);
      expect(existsSync(task.directorGuide)).toBe(true);
      expect(existsSync(task.timelineGuide)).toBe(true);
      expect(task.directorGuide).not.toBe(task.timelineGuide);
      expect(result.copyPrompt).toContain(task.timelineGuide);
      expect(existsSync(task.audioManifest)).toBe(true);
      expect(task.defaultLayout).toEqual(DEFAULT_LAYOUT);
      expect(task.commands.apply).toContain(task.patchPath);
      expect(task.allowedPatchModes).toEqual(["replace_full"]);
      write(task.patchPath, {
        mode: "replace_full",
        timeline: { ...t, meta: { ...t.meta, title: "分镜" + i } },
      });
      return task;
    }),
  );
  // 两个 CLI 独立启动，确保并发写保护不依赖进程内共享状态。
  const outcomes = await Promise.allSettled(
    packs.map((p) =>
      promisify(execFile)(
        process.execPath,
        [
          "--import",
          "tsx",
          "packages/cli/src/index.ts",
          "apply",
          d,
          p.patchPath,
        ],
        { cwd: p.workbenchRoot },
      ),
    ),
  );
  expect(outcomes.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(store.listSnapshots("test")).toHaveLength(1);
  expect(store.loadTimeline("test").meta.title).toMatch(/^分镜[12]$/);
  for (const p of packs)
    await expect(applyTimelinePatchFile(d, p.patchPath)).rejects.toThrow(
      /版本|过期/,
    );
  expect(store.listSnapshots("test")).toHaveLength(1);
});

it("禁止视觉复核写回、跨项目投递和错用补丁类型，普通旧补丁仍可用", async () => {
  const store = new ProjectStore(mkdtempSync("../../projects/cli-"));
  const d = store.createProject("test", "初稿");
  const other = store.createProject("other", "其他工程");
  const review = read(
    (await createAgentTaskPack(d, { kind: "visual_qa" })).taskPath,
  );
  expect(review.allowedPatchModes).toEqual([]);
  expect(review.commands.apply).toBeUndefined();
  expect(review.missingEvidence).toContain("contactSheet");
  const patch = { mode: "replace_full", timeline: store.loadTimeline("test") };
  write(review.patchPath, patch);
  await expect(applyTimelinePatchFile(d, review.patchPath)).rejects.toThrow(
    /只读/,
  );
  const images = read(
    (await createAgentTaskPack(d, { kind: "generate_images" })).taskPath,
  );
  write(images.patchPath, patch);
  await expect(applyTimelinePatchFile(d, images.patchPath)).rejects.toThrow(
    /补丁类型/,
  );
  await expect(applyTimelinePatchFile(other, images.patchPath)).rejects.toThrow(
    /项目/,
  );
  expect(store.listSnapshots("test")).toHaveLength(0);
  const plan = read(
    (await createAgentTaskPack(d, { kind: "plan_storyboard" })).taskPath,
  );
  const data = patch.timeline;
  write(plan.patchPath, {
    ...patch,
    timeline: {
      ...data,
      source: { ...data.source, cutVideoPath: "other.mp4" },
    },
  });
  await expect(applyTimelinePatchFile(d, plan.patchPath)).rejects.toThrow(
    /粗剪/,
  );
  write(plan.patchPath, {
    ...patch,
    timeline: {
      ...data,
      factsToVerify: [
        { id: "f", sceneId: "s", claim: "有待核实", verified: true },
      ],
    },
  });
  await expect(applyTimelinePatchFile(d, plan.patchPath)).rejects.toThrow(
    /核验/,
  );
  expect(store.listSnapshots("test")).toHaveLength(0);
  write(d + "/legacy.json", patch);
  await applyTimelinePatchFile(d, d + "/legacy.json");
  const prefix = d + "/requests/task_001_123456";
  const patchPath = prefix + ".patch.json";
  write(prefix + ".json", {
    kind: "plan_storyboard",
    projectDir: d,
    patchPath,
  });
  write(patchPath, patch);
  await applyTimelinePatchFile(d, patchPath);
  expect(store.listSnapshots("test")).toHaveLength(2);
});
