import { beforeEach, afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  ProjectStore,
  read,
  write,
} from "../../../apps/server/src/store/project-store";
import { createAgentTaskPack } from "../../../apps/server/src/tasks/task-pack";
import { ff } from "../../../apps/server/src/media/ffmpeg";
import { applyTimelinePatchFile } from "../src/apply-patch";

let store: ProjectStore, d: string;
const video = {
  kind: "video_broll" as const,
  id: "clip",
  startFrame: 0,
  endFrame: 30,
  anchorWordIds: ["first", "last"],
  videoPath: "assets/old.mp4",
  trimStartSec: 0,
  muted: true as const,
};
const oral = {
  kind: "aroll_camera" as const,
  id: "speech",
  startFrame: 30,
  endFrame: 60,
  zoomFrom: 1,
  zoomTo: 1,
  easing: "smooth" as const,
};
const replacement = {
  ...video,
  videoPath: "assets/new.mp4",
  trimStartSec: 0.5,
  overlayCaption: "新片段",
};
const pending = {
  ...video,
  id: "pending",
  startFrame: 60,
  endFrame: 90,
  videoPath: "assets/missing.mp4",
};

beforeEach(async () => {
  store = new ProjectStore(mkdtempSync(join(tmpdir(), "annotation-")));
  d = store.createProject("case", "插片返修");
  const timeline = store.loadTimeline("case");
  timeline.scenes = [video, oral, pending];
  store.saveTimeline("case", timeline, "fixture");
  // 本地合成可用素材。选中的旧插片和另一个镜头故意缺文件，修复目标不应被其他镜头拦截。
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=80x80:d=1.5:r=30",
    join(d, "assets/new.mp4"),
  );
});
afterEach(() => rmSync(store.root, { recursive: true, force: true }));

async function annotate(scene = video.id, frame = 0) {
  const task = await createAgentTaskPack(
    d,
    {
      kind: "apply_annotation",
      sceneId: scene,
      frame,
      instruction: "请从半秒处播放新插片并换注释",
      box: { x: 0.15, y: 0.2, w: 0.5, h: 0.5 },
    },
    join(d, "assets/new.mp4"),
  );
  return read(task.taskPath);
}
async function apply(path: string, ...scenes: object[]) {
  write(path, { mode: "upsert_scenes", scenes });
  return applyTimelinePatchFile(d, path);
}

it("插片可单独换源、改入点与叠字，未完成的其他镜头不阻断返修，旧任务过期", async () => {
  const task = await annotate(),
    stale = await annotate();
  expect(task.allowedPatchModes).toEqual(["upsert_scenes"]);
  expect(task.allowedTransitions).toEqual(["keep_video_broll"]);
  await apply(task.patchPath, replacement);
  expect(store.loadTimeline("case").scenes).toEqual([
    replacement,
    oral,
    pending,
  ]);
  await expect(apply(stale.patchPath, replacement)).rejects.toThrow(/过期/);
  const next = await annotate();
  await apply(next.patchPath, { ...video, videoPath: replacement.videoPath });
  expect(store.loadTimeline("case").scenes[0]).not.toHaveProperty(
    "overlayCaption",
  );
});

it("拒绝更换目标、类型、帧区间、锚点、静音状态或越权追加镜头，不改变时间线和快照", async () => {
  const { patchPath } = await annotate();
  const before = store.loadTimeline("case"),
    history = store.listSnapshots("case");
  for (const body of [
    { ...replacement, id: pending.id },
    { ...oral, id: video.id, startFrame: 0, endFrame: 30 },
    { ...replacement, startFrame: 1 },
    { ...replacement, endFrame: 29 },
    { ...replacement, anchorWordIds: ["last", "first"] },
    { ...replacement, anchorWordIds: undefined },
    { ...replacement, muted: false },
  ])
    await expect(apply(patchPath, body)).rejects.toThrow();
  await expect(apply(patchPath, replacement, pending)).rejects.toThrow(/批注/);
  write(patchPath, {
    mode: "update_scene_props",
    sceneId: video.id,
    props: { text: "替换" },
  });
  await expect(applyTimelinePatchFile(d, patchPath)).rejects.toThrow(
    /补丁类型/,
  );
  const speech = await annotate(oral.id, 30);
  await expect(
    apply(speech.patchPath, {
      ...replacement,
      id: oral.id,
      startFrame: 30,
      endFrame: 60,
    }),
  ).rejects.toThrow(/口播/);
  expect(store.loadTimeline("case")).toEqual(before);
  expect(store.listSnapshots("case")).toEqual(history);
});

it("批注沿用视频轨、项目路径与实际入点时长校验", async () => {
  const { patchPath } = await annotate();
  symlinkSync(join(d, "assets/new.mp4"), join(d, "assets/link.mp4"));
  writeFileSync(join(d, "assets/fake.mp4"), "无效视频");
  for (const videoPath of [
    "assets/link.mp4",
    "assets/../assets/new.mp4",
    "https://example.invalid/v.mp4",
    "assets/absent.mp4",
    join(d, "assets/new.mp4"),
  ])
    await expect(
      apply(patchPath, { ...replacement, videoPath }),
    ).rejects.toThrow(/VIDEO_PENDING/);
  await expect(
    apply(patchPath, { ...replacement, videoPath: "assets/fake.mp4" }),
  ).rejects.toThrow(/VIDEO_INVALID/);
  await expect(
    apply(patchPath, { ...replacement, trimStartSec: 0.5 + 1 / 30 }),
  ).rejects.toThrow(/VIDEO_TOO_SHORT/);
});
