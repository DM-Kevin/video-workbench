import { applyTimelinePatchFile } from "../../../packages/cli/src/apply-patch";
import { read, write } from "../src/store/project-store";
import { it, expect } from "vitest";
import { mkdtempSync, statSync, readFileSync } from "node:fs";
import {
  ProjectStore,
  assertAsciiPath,
  AsciiPathError,
} from "../src/store/project-store";
import { ff, createAnnotatedFrame } from "../src/media/ffmpeg";
import { createAgentTaskPack } from "../src/tasks/task-pack";
it("路径、快照、越界红框与纯口播", async () => {
  expect(() => assertAsciiPath("/tmp/中文")).toThrow(AsciiPathError);
  assertAsciiPath("/tmp/vw-test/ep01");
  const store = new ProjectStore(mkdtempSync("../../projects/store-")),
    d = store.createProject("demo", "原始");
  const t = store.loadTimeline("demo");
  t.scenes = [
    {
      kind: "aroll_camera",
      id: "s",
      startFrame: 0,
      endFrame: 30,
      zoomFrom: 1,
      zoomTo: 1.1,
      easing: "snap",
    },
  ];
  store.saveTimeline("demo", t, "first");
  t.meta.title = "新";
  store.saveTimeline("demo", t, "second");
  expect(store.listSnapshots("demo")).toHaveLength(2);
  store.rollbackSnapshot("demo", store.listSnapshots("demo")[0]);
  expect(store.loadTimeline("demo").meta.title).toBe("原始");
  await ff("-f", "lavfi", "-i", "color=blue:d=1", t.source.cutVideoPath);
  const box = { x: -0.2, y: 0.9, w: 0.5, h: 0.4 };
  const { clampedBox, pngPath } = await createAnnotatedFrame(
    t.source.cutVideoPath,
    0,
    30,
    box,
    d + "/box.png",
  );
  expect(clampedBox.x).toBe(0);
  expect(clampedBox.y + clampedBox.h).toBeLessThanOrEqual(1);
  expect(statSync(pngPath).size).toBeGreaterThan(0);
  t.scenes.push({ ...t.scenes[0], id: "other" });
  store.saveTimeline("demo", t, "two");
  const r = await createAgentTaskPack(d, {
    kind: "apply_annotation",
    sceneId: "s",
    frame: 0,
    box,
    instruction: "加角标",
  });
  const { patchPath } = read(r.taskPath);
  // 即便镜头编号存在，也不允许批注任务操作用户没选中的镜头。
  expect(read(r.taskPath).allowedPatchModes).toEqual(["upsert_scenes"]);
  write(patchPath, { mode: "upsert_scenes", scenes: [t.scenes[1]] });
  await expect(applyTimelinePatchFile(d, patchPath)).rejects.toThrow(/批注/);
  write(patchPath, {
    mode: "upsert_scenes",
    scenes: [{ ...t.scenes[0], zoomTo: 1.08 }],
  });
  await applyTimelinePatchFile(d, patchPath);
  expect(store.loadTimeline("demo").scenes[0]).toMatchObject({ zoomTo: 1.08 });
  expect(
    JSON.parse(readFileSync(r.taskPath, "utf8")).allowedTransitions,
  ).toEqual([
    "keep_aroll",
    "convert_to_pip_overlay",
    "convert_to_motion_broll",
  ]);
});
